// Sends the daily summary push to every device whose local digest time has
// come. Called every 5 minutes by pg_cron (see the 20261202000000_finora_push_digest
// migration) with the shared CRON_SECRET in the x-cron-secret header; there is
// no user JWT, so verify_jwt is off for this function in config.toml.
//
// For each due device: claim it for its local date first (a conditional
// update, so overlapping or retried runs cannot send twice), work out today's
// figures from the synced data, and send through the Expo push service.
// Never logs amounts, tokens or notification text.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { adminClient, json } from '../_shared/auth.ts';
import {
  buildDigestText,
  chunk,
  deviceKey,
  digestMessage,
  dueLocalDate,
  PUSH_BATCH_SIZE,
  supersededRows,
  ticketAction,
  timingSafeEqual,
  type DigestFigures,
  type ExpoPushMessage,
  type PushDeviceRow,
  type PushTicket,
} from './logic.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const PAGE_SIZE = 200;
/** Stop starting new pages after this long; the rest stay due and go out on the next run. */
const TIME_BUDGET_MS = 40_000;
/** Parallel database calls while claiming devices and reading figures. */
const CONCURRENCY = 10;

interface Stats {
  due: number;
  sent: number;
  skipped: number;
  forgotten: number;
  failed: number;
  errors: Record<string, number>;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Constant-time check of the cron secret (hashing first makes the lengths equal). */
async function secretMatches(given: string | null, expected: string): Promise<boolean> {
  if (!given) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return timingSafeEqual(a, b);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function countError(stats: Stats, code: string): void {
  stats.errors[code] = (stats.errors[code] ?? 0) + 1;
}

interface Claimed {
  device: PushDeviceRow;
  localDate: string;
}

/** Marks the device as sent for `localDate` unless another run already did. True when this run owns it. */
async function claim(admin: SupabaseClient, device: PushDeviceRow, localDate: string): Promise<boolean> {
  const { data, error } = await admin
    .from('push_devices')
    .update({ last_sent_on: localDate })
    .eq('user_id', device.user_id)
    .eq('device_id', device.device_id)
    .or(`last_sent_on.is.null,last_sent_on.lt.${localDate}`)
    .select('device_id');
  if (error) throw new Error(`claim: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** Gives a claimed device back (its push could not be handed to Expo), so the next run tries again. */
async function release(admin: SupabaseClient, { device, localDate }: Claimed): Promise<void> {
  const { error } = await admin
    .from('push_devices')
    .update({ last_sent_on: device.last_sent_on })
    .eq('user_id', device.user_id)
    .eq('device_id', device.device_id)
    .eq('last_sent_on', localDate);
  if (error) console.error('daily-digest: release failed', { message: error.message });
}

async function forget(admin: SupabaseClient, device: PushDeviceRow): Promise<void> {
  const { error } = await admin
    .from('push_devices')
    .delete()
    .eq('user_id', device.user_id)
    .eq('device_id', device.device_id)
    .eq('expo_push_token', device.expo_push_token); // not a row that has since re-registered with a new token
  if (error) console.error('daily-digest: removing a device failed', { message: error.message });
}

async function loadFigures(admin: SupabaseClient, userId: string, localDate: string): Promise<DigestFigures> {
  const { data, error } = await admin.rpc('finora_digest_figures', { p_user_id: userId, p_on: localDate }).single();
  if (error) throw new Error(`figures: ${error.message}`);
  const row = data as {
    spent_today_minor: number | string;
    expense_count_today: number;
    spent_month_minor: number | string;
    monthly_budget_minor: number | string | null;
  };
  return {
    spentTodayMinor: Number(row.spent_today_minor),
    expenseCountToday: Number(row.expense_count_today),
    spentThisMonthMinor: Number(row.spent_month_minor),
    monthlyBudgetMinor: row.monthly_budget_minor === null ? null : Number(row.monthly_budget_minor),
  };
}

/** Posts one batch (≤100) to Expo, retrying 429 and 5xx with backoff. Returns the tickets in message order, or null. */
async function postBatch(messages: ExpoPushMessage[]): Promise<PushTicket[] | null> {
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN'); // only needed if "enhanced push security" is on
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(messages),
      });
      if (res.status === 429 || res.status >= 500) continue;
      const payload = (await res.json().catch(() => null)) as { data?: PushTicket[]; errors?: { code?: string }[] } | null;
      if (!res.ok || !payload?.data) {
        console.error('daily-digest: push request rejected', { status: res.status, codes: payload?.errors?.map((e) => e.code) });
        return null;
      }
      return payload.data;
    } catch (e) {
      console.error('daily-digest: push request failed', { message: e instanceof Error ? e.message : String(e) });
    }
  }
  return null;
}

async function processPage(admin: SupabaseClient, page: PushDeviceRow[], stats: Stats): Promise<void> {
  const now = new Date();
  const due = page.flatMap((device) => {
    const localDate = dueLocalDate(device, now);
    return localDate ? [{ device, localDate }] : [];
  });
  if (due.length === 0) return;
  stats.due += due.length;

  // The same phone registered under another, more recent account: drop the old row instead of sending.
  const tokens = [...new Set(due.map((d) => d.device.expo_push_token))];
  const { data: sameTokenRows, error: tokenError } = await admin
    .from('push_devices')
    .select('user_id, device_id, expo_push_token, updated_at')
    .in('expo_push_token', tokens);
  if (tokenError) throw new Error(`tokens: ${tokenError.message}`);
  const superseded = supersededRows(sameTokenRows ?? []);

  const claimed: Claimed[] = [];
  await mapLimit(due, CONCURRENCY, async (item) => {
    if (superseded.has(deviceKey(item.device))) {
      await forget(admin, item.device);
      stats.forgotten++;
      return;
    }
    try {
      if (await claim(admin, item.device, item.localDate)) claimed.push(item);
      else stats.skipped++; // another run got there first
    } catch (e) {
      // Not claimed, so it stays due and the next run tries again.
      console.error('daily-digest: claim failed', { message: e instanceof Error ? e.message : String(e) });
      stats.failed++;
    }
  });

  // Figures once per user and local date (a user may have several phones).
  const figures = new Map<string, Promise<DigestFigures>>();
  const ready: { item: Claimed; message: ExpoPushMessage }[] = [];
  await mapLimit(claimed, CONCURRENCY, async (item) => {
    const key = `${item.device.user_id}|${item.localDate}`;
    if (!figures.has(key)) figures.set(key, loadFigures(admin, item.device.user_id, item.localDate));
    try {
      const content = buildDigestText(await figures.get(key)!, item.device.currency, item.device.hide_amounts);
      ready.push({ item, message: digestMessage(item.device.expo_push_token, content) });
    } catch (e) {
      console.error('daily-digest: figures failed', { message: e instanceof Error ? e.message : String(e) });
      stats.failed++;
      await release(admin, item);
    }
  });

  for (const batch of chunk(ready, PUSH_BATCH_SIZE)) {
    const tickets = await postBatch(batch.map((b) => b.message));
    if (!tickets) {
      stats.failed += batch.length;
      await mapLimit(batch, CONCURRENCY, (b) => release(admin, b.item));
      continue;
    }
    await mapLimit(batch.map((b, i) => ({ b, ticket: tickets[i] })), CONCURRENCY, async ({ b, ticket }) => {
      const action = ticketAction(ticket);
      if (action === 'ok') stats.sent++;
      else if (action === 'forget-device') {
        stats.forgotten++;
        await forget(admin, b.item.device);
      } else {
        stats.failed++;
        countError(stats, (ticket?.status === 'error' && ticket.details?.error) || 'Unknown');
      }
    });
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const expected = Deno.env.get('CRON_SECRET');
  if (!expected) {
    console.error('daily-digest: CRON_SECRET is not set');
    return json({ error: 'Not configured' }, 500);
  }
  if (!(await secretMatches(req.headers.get('x-cron-secret'), expected))) return json({ error: 'Unauthorized' }, 401);

  const admin = adminClient();
  const started = Date.now();
  const stats: Stats = { due: 0, sent: 0, skipped: 0, forgotten: 0, failed: 0, errors: {} };
  let after: { user_id: string; device_id: string } | null = null;

  try {
    while (Date.now() - started < TIME_BUDGET_MS) {
      const { data, error } = await admin.rpc('finora_due_push_devices', {
        p_after_user: after?.user_id ?? null,
        p_after_device: after?.device_id ?? null,
        p_limit: PAGE_SIZE,
      });
      if (error) throw new Error(`due devices: ${error.message}`);
      const page = (data ?? []) as PushDeviceRow[];
      if (page.length === 0) break;
      const last = page[page.length - 1];
      after = { user_id: last.user_id, device_id: last.device_id };
      await processPage(admin, page, stats);
      if (page.length < PAGE_SIZE) break;
    }
  } catch (e) {
    console.error('daily-digest: run stopped', { message: e instanceof Error ? e.message : String(e), ...stats });
    return json({ error: 'Run stopped early', ...stats }, 500);
  }

  console.log('daily-digest: done', { ...stats, ms: Date.now() - started });
  return json(stats);
});
