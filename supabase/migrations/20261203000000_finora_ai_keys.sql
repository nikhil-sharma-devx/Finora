-- "Use your own Gemini API key".
--
-- The key itself is stored only in Supabase Vault (encrypted at rest). This
-- table holds a pointer to the Vault secret plus what the app may show: the
-- last 4 characters and the key's status. The app can read those columns of
-- its own row and nothing else; every write goes through the ai-key Edge
-- Function (service role), which validates the key first.

create table public.ai_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  vault_secret_id uuid not null,
  last4 text not null check (char_length(last4) = 4),
  status text not null default 'active' check (status in ('active', 'invalid', 'quota')),
  updated_at timestamptz not null default now()
);

alter table public.ai_keys enable row level security;

revoke all on public.ai_keys from anon, authenticated;
-- Column-level grant: vault_secret_id stays invisible to the app.
grant select (user_id, last4, status, updated_at) on public.ai_keys to authenticated;
create policy "own row: select" on public.ai_keys for select to authenticated using ((select auth.uid()) = user_id);
-- No insert/update/delete policies: the app cannot write this table.

-- Removing the row (key removed, or account deleted through the auth.users
-- cascade) also removes the key from Vault, so it never outlives its owner.
create function public.finora_ai_keys_delete_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.vault_secret_id;
  return old;
end;
$$;

create trigger ai_keys_delete_secret after delete on public.ai_keys
  for each row execute function public.finora_ai_keys_delete_secret();

-- Adds or replaces the user's key. Called only by the ai-key function after it validated the key.
create function public.finora_ai_key_set(p_user_id uuid, p_key text, p_status text default 'active')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
  secret uuid;
begin
  if p_status not in ('active', 'invalid', 'quota') then
    raise exception 'bad status';
  end if;
  select vault_secret_id into existing from public.ai_keys where user_id = p_user_id for update;
  if existing is not null then
    perform vault.update_secret(existing, p_key);
    update public.ai_keys
      set last4 = right(p_key, 4), status = p_status, updated_at = now()
      where user_id = p_user_id;
  else
    secret := vault.create_secret(p_key, 'finora_ai_key:' || p_user_id::text, 'User Gemini API key (Finora)');
    insert into public.ai_keys (user_id, vault_secret_id, last4, status)
      values (p_user_id, secret, right(p_key, 4), p_status);
  end if;
end;
$$;

-- The decrypted key, for the Edge Functions that call Gemini on the user's behalf.
create function public.finora_ai_key_get(p_user_id uuid)
returns table (key text, status text, updated_at timestamptz)
language sql
security definer
set search_path = ''
stable
as $$
  select s.decrypted_secret, k.status, k.updated_at
  from public.ai_keys k
  join vault.decrypted_secrets s on s.id = k.vault_secret_id
  where k.user_id = p_user_id;
$$;

create function public.finora_ai_key_mark(p_user_id uuid, p_status text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_keys set status = p_status, updated_at = now()
  where user_id = p_user_id and p_status in ('active', 'invalid', 'quota');
$$;

create function public.finora_ai_key_delete(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_keys where user_id = p_user_id; -- the trigger removes the Vault secret
$$;

-- Only the service role (Edge Functions) may call these; never the app.
revoke all on function public.finora_ai_key_set(uuid, text, text) from public, anon, authenticated;
revoke all on function public.finora_ai_key_get(uuid) from public, anon, authenticated;
revoke all on function public.finora_ai_key_mark(uuid, text) from public, anon, authenticated;
revoke all on function public.finora_ai_key_delete(uuid) from public, anon, authenticated;
revoke all on function public.finora_ai_keys_delete_secret() from public, anon, authenticated;
grant execute on function public.finora_ai_key_set(uuid, text, text) to service_role;
grant execute on function public.finora_ai_key_get(uuid) to service_role;
grant execute on function public.finora_ai_key_mark(uuid, text) to service_role;
grant execute on function public.finora_ai_key_delete(uuid) to service_role;
