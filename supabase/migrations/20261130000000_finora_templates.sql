-- Quick-add templates, archived accounts and 50/30/20 category buckets.
-- Same conventions as earlier migrations. Additive only: older app versions keep syncing.

create table public.templates (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('expense', 'income', 'transfer')),
  amount_minor bigint check (amount_minor > 0),
  category_id text,
  account_id text,
  to_account_id text,
  note text not null default '' check (char_length(note) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  check (kind = 'transfer' or category_id is not null)
);

create index templates_pull_idx on public.templates (user_id, server_updated_at);
create trigger templates_touch before insert or update on public.templates for each row execute function public.finora_touch_row();
alter table public.templates enable row level security;
create policy "own rows: select" on public.templates for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.templates for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.templates for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.templates to authenticated;
revoke all on public.templates from anon;

alter table public.accounts add column archived_at timestamptz;
alter table public.categories add column bucket text check (bucket in ('need', 'want', 'savings'));
