// Adds, replaces or removes the caller's own Gemini API key.
//   POST   { key }  → validates the key with a free Gemini call, then stores it in Vault.
//   DELETE          → removes the key from Vault and the ai_keys row.
// The key is never logged and never returned; the app reads only last4/status from ai_keys.
import { adminClient, json, requireUser } from '../_shared/auth.ts';
import { last4, looksLikeGeminiKey, validateKey } from '../_shared/gemini.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST' && req.method !== 'DELETE') return json({ error: 'Method not allowed' }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user) return json({ error: 'Not signed in' }, 401);

  if (req.method === 'DELETE') {
    const { error } = await admin.rpc('finora_ai_key_delete', { p_user_id: user.id });
    if (error) {
      console.error('ai-key: delete failed', { message: error.message });
      return json({ error: 'Could not remove the key. Please try again.' }, 500);
    }
    return json({ removed: true });
  }

  let key: unknown;
  try {
    key = (await req.json())?.key;
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  if (typeof key !== 'string') return json({ error: 'Paste your Gemini API key.' }, 400);
  key = key.trim();
  if (!looksLikeGeminiKey(key as string)) {
    return json({ error: "That doesn't look like a Gemini API key. Copy it again from Google AI Studio." }, 400);
  }

  const check = await validateKey(fetch, key as string);
  if (check === 'invalid') {
    return json({ error: 'Google rejected this key. Check that it is a Gemini API key and that the Gemini API is enabled for it.' }, 422);
  }
  if (check === 'unreachable') {
    return json({ error: "Couldn't reach Google to check the key. Please try again." }, 502);
  }

  // A key that is valid but out of quota is saved; Finora's key is used until its quota is back.
  const status = check === 'quota' ? 'quota' : 'active';
  const { error } = await admin.rpc('finora_ai_key_set', { p_user_id: user.id, p_key: key, p_status: status });
  if (error) {
    console.error('ai-key: save failed', { message: error.message });
    return json({ error: 'Could not save the key. Please try again.' }, 500);
  }
  return json({ last4: last4(key as string), status });
});
