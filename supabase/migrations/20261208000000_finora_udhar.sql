-- App 1.11: udhar ledger (money lent to or borrowed from someone, and each part-payment back).
-- Same conventions as earlier migrations: composite key per user, own-rows RLS, server timestamp for incremental pull.

create table public.udhar_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  person_name text not null check (char_length(person_name) between 1 and 200),
  direction text not null check (direction in ('lent', 'borrowed')),
  amount_minor bigint not null check (amount_minor > 0),
  occurred_on date not null,
  account_id text,
  tx_id text,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.udhar_payments (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  entry_id text not null,
  amount_minor bigint not null check (amount_minor > 0),
  occurred_on date not null,
  account_id text,
  tx_id text,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

do $$
declare
  t text;
begin
  foreach t in array array['udhar_entries', 'udhar_payments']
  loop
    execute format('create index %I on public.%I (user_id, server_updated_at)', t || '_pull_idx', t);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.finora_touch_row()',
      t || '_touch', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end
$$;
