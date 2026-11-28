// Permanently deletes the calling user: first any receipt photos in Storage
// (left from test builds; files are not covered by database cascades) and
// their own Gemini key in Vault, then the user, which removes all their rows
// through the ON DELETE CASCADE on auth.users.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { adminClient, json, requireUser } from '../_shared/auth.ts';

const RECEIPTS_BUCKET = 'receipts';
const PAGE = 1000;

async function deleteReceipts(admin: SupabaseClient, userId: string): Promise<void> {
  const bucket = admin.storage.from(RECEIPTS_BUCKET);
  for (;;) {
    const { data, error } = await bucket.list(userId, { limit: PAGE });
    if (error) throw new Error(`Listing receipts failed: ${error.message}`);
    if (!data || data.length === 0) return;
    const { error: removeError } = await bucket.remove(data.map((f) => `${userId}/${f.name}`));
    if (removeError) throw new Error(`Removing receipts failed: ${removeError.message}`);
    if (data.length < PAGE) return;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user) return json({ error: 'Not signed in' }, 401);

  try {
    await deleteReceipts(admin, user.id);
  } catch (e) {
    console.error('delete-account: receipts', { userId: user.id, message: e instanceof Error ? e.message : String(e) });
    return json({ error: 'Could not delete the account. Please try again.' }, 500);
  }

  // The user's own Gemini key lives in Vault, which the auth.users cascade does not reach directly.
  // Deleting the row removes the Vault secret (trigger); done explicitly first so a failure stops here.
  const { error: keyError } = await admin.rpc('finora_ai_key_delete', { p_user_id: user.id });
  if (keyError) {
    console.error('delete-account: ai key', { userId: user.id, message: keyError.message });
    return json({ error: 'Could not delete the account. Please try again.' }, 500);
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    console.error('delete-account failed', { userId: user.id, message: error.message });
    return json({ error: 'Could not delete the account. Please try again.' }, 500);
  }
  return json({ deleted: true });
});
