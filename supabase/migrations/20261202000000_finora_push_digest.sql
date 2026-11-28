-- Server-sent daily summary (push digest).
--
-- Each signed-in install that wants the daily summary registers one row in
-- push_devices with its Expo push token, IANA time zone, chosen local time,
-- privacy choice and currency. Every 5 minutes pg_cron calls the daily-digest
-- Edge Function, which picks the devices whose local time has passed their
-- digest time today, works out today's figures from the synced data, and
-- sends them through the Expo push service. last_sent_on (a local date) makes
-- sure a device gets at most one summary per local day.
--
-- ONE-TIME SETUP (not in this file, because secrets must not live in git).
-- Run in the SQL editor, using the same random value as the function's
-- CRON_SECRET (`npx supabase secrets set CRON_SECRET=...`):
--
--   select vault.create_secret('https://ltzwztxwaijcyzrglrsc.supabase.co', 'finora_project_url');
--   select vault.create_secret('<the CRON_SECRET value>', 'finora_daily_digest_cron_secret');
--
-- To rotate the secret later: select vault.update_secret(
--   (select id from vault.secrets where name = 'finora_daily_digest_cron_secret'), '<new value>');
-- and set the same value with `npx supabase secrets set CRON_SECRET=...`.
--
-- Until both Vault secrets exist the cron job fails harmlessly every 5 minutes
-- (see cron.job_run_details).

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ------------------------------------------------------------------ table

/** True for names Postgres knows as time zones (IANA names such as 'Asia/Kolkata'). */
create or replace function public.finora_is_valid_time_zone(tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = tz);
$$;

create table if not exists public.push_devices (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A random id made once per install (kept outside the app database, so it survives sign-out).
  device_id text not null check (char_length(device_id) between 8 and 64),
  expo_push_token text not null check (char_length(expo_push_token) between 1 and 255),
  platform text not null check (platform in ('android', 'ios')),
  time_zone text not null check (char_length(time_zone) <= 64 and public.finora_is_valid_time_zone(time_zone)),
  digest_enabled boolean not null default true,
  -- Local "HH:MM", zero-padded, so it compares correctly as text.
  digest_time text not null default '21:00' check (digest_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- Privacy mode: no amounts in the notification (it shows on the lock screen). Private unless told otherwise.
  hide_amounts boolean not null default true,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  -- The device's local date of the last summary sent (or skipped, see the trigger). Written by the server only.
  last_sent_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

-- The cron scan walks enabled devices in primary-key order.
create index if not exists push_devices_digest_scan_idx on public.push_devices (user_id, device_id) where digest_enabled;
-- Finding other accounts' rows for the same phone (account switch on one install).
create index if not exists push_devices_token_idx on public.push_devices (expo_push_token);
-- Today's and this month's expenses for one user.
create index if not exists transactions_user_expense_day_idx on public.transactions (user_id, occurred_on)
  where kind = 'expense' and deleted_at is null;

/**
 * - updated_at: when the app last wrote the row (it re-registers on every launch),
 *   so a server-only write of last_sent_on keeps it.
 * - A new registration, or a new digest time or time zone, that is already past
 *   today's digest time starts tomorrow, like the on-phone digest does, instead
 *   of sending one straight away.
 */
create or replace function public.finora_push_devices_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  local_now timestamp := now() at time zone new.time_zone;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  elsif new.last_sent_on is distinct from old.last_sent_on
    and (new.expo_push_token, new.platform, new.time_zone, new.digest_enabled, new.digest_time, new.hide_amounts, new.currency)
      is not distinct from (old.expo_push_token, old.platform, old.time_zone, old.digest_enabled, old.digest_time, old.hide_amounts, old.currency) then
    new.updated_at := old.updated_at; -- the server marking a summary as sent
    return new;
  else
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  if (tg_op = 'INSERT' or new.digest_time is distinct from old.digest_time or new.time_zone is distinct from old.time_zone)
    and to_char(local_now, 'HH24:MI') >= new.digest_time then
    new.last_sent_on := greatest(coalesce(new.last_sent_on, local_now::date), local_now::date);
  end if;
  return new;
end;
$$;

drop trigger if exists push_devices_touch on public.push_devices;
create trigger push_devices_touch before insert or update on public.push_devices
  for each row execute function public.finora_push_devices_touch();

-- ------------------------------------------------------------------ access

alter table public.push_devices enable row level security;

drop policy if exists "own rows: select" on public.push_devices;
drop policy if exists "own rows: insert" on public.push_devices;
drop policy if exists "own rows: update" on public.push_devices;
drop policy if exists "own rows: delete" on public.push_devices;
create policy "own rows: select" on public.push_devices for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.push_devices for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.push_devices for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.push_devices for delete to authenticated
  using ((select auth.uid()) = user_id);

-- anon gets nothing; the app may write every column except the server's last_sent_on and the timestamps.
revoke all on public.push_devices from anon, authenticated;
grant select, delete on public.push_devices to authenticated;
grant insert (user_id, device_id, expo_push_token, platform, time_zone, digest_enabled, digest_time, hide_amounts, currency)
  on public.push_devices to authenticated;
-- user_id and device_id are included because PostgREST's upsert sets every column it was sent;
-- the update policy's check still pins user_id to the caller.
grant update (user_id, device_id, expo_push_token, platform, time_zone, digest_enabled, digest_time, hide_amounts, currency)
  on public.push_devices to authenticated;

-- ------------------------------------------------------------------ server-side helpers (service role only)

/**
 * Devices due a summary now: digest on, local time at or past digest_time,
 * nothing sent yet for the local date, and registered (app opened) in the
 * last 45 days. Keyset-paged by (user_id, device_id).
 */
create or replace function public.finora_due_push_devices(
  p_after_user uuid default null,
  p_after_device text default null,
  p_limit integer default 200
)
returns setof public.push_devices
language sql
stable
set search_path = ''
as $$
  select d.*
  from public.push_devices d
  where d.digest_enabled
    and d.updated_at > now() - interval '45 days'
    and (p_after_user is null or (d.user_id, d.device_id) > (p_after_user, p_after_device))
    and (d.last_sent_on is null or d.last_sent_on < (now() at time zone d.time_zone)::date)
    and to_char(now() at time zone d.time_zone, 'HH24:MI') >= d.digest_time
  order by d.user_id, d.device_id
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

/**
 * The summary's figures for one user and local date, from synced data:
 * expenses on that day (total and count), expenses in that whole month (as
 * the app's budget screen counts them) and the overall monthly budget.
 */
create or replace function public.finora_digest_figures(p_user_id uuid, p_on date)
returns table (
  spent_today_minor bigint,
  expense_count_today integer,
  spent_month_minor bigint,
  monthly_budget_minor bigint
)
language sql
stable
set search_path = ''
as $$
  select
    coalesce(sum(t.amount_minor) filter (where t.occurred_on = p_on), 0)::bigint,
    (count(*) filter (where t.occurred_on = p_on))::integer,
    coalesce(sum(t.amount_minor), 0)::bigint,
    (
      select b.amount_minor
      from public.budgets b
      where b.user_id = p_user_id and b.category_id is null and b.deleted_at is null
      order by b.updated_at desc
      limit 1
    )
  from public.transactions t
  where t.user_id = p_user_id
    and t.kind = 'expense'
    and t.deleted_at is null
    and t.occurred_on >= date_trunc('month', p_on)::date
    and t.occurred_on < (date_trunc('month', p_on) + interval '1 month')::date;
$$;

revoke all on function public.finora_due_push_devices(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.finora_digest_figures(uuid, date) from public, anon, authenticated;
grant execute on function public.finora_due_push_devices(uuid, text, integer) to service_role;
grant execute on function public.finora_digest_figures(uuid, date) to service_role;

-- ------------------------------------------------------------------ schedule

-- Every 5 minutes. Re-running cron.schedule with the same name replaces the job.
-- The URL and the shared secret come from Vault at run time (see the top of this file).
select cron.schedule(
  'finora-daily-digest',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'finora_project_url') || '/functions/v1/daily-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'finora_daily_digest_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id;
  $cron$
);
