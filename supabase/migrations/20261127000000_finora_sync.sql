-- Finora cloud sync schema.
--
-- Every row belongs to one user (user_id) and is only visible to that user via
-- row-level security. Primary keys are (user_id, id) because the app's default
-- category ids ("cat_food", ...) and import ids are the same on every device.
--
-- server_updated_at is set by the database, never by the client, so pulls are
-- immune to wrong phone clocks. updated_at is the client's edit time and is used
-- for last-write-wins: an update carrying an older updated_at is ignored.

create or replace function public.finora_touch_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null; -- stale write from another device: keep the newer row
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

create table public.categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) <= 60),
  kind text not null check (kind in ('expense', 'income')),
  icon text not null,
  color text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('expense', 'income')),
  amount_minor bigint not null check (amount_minor > 0),
  category_id text not null,
  note text not null default '' check (char_length(note) <= 500),
  occurred_on date not null,
  source text not null default 'manual' check (source in ('manual', 'import')),
  dedupe_key text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  category_id text, -- null = overall monthly budget
  amount_minor bigint not null check (amount_minor > 0),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index categories_pull_idx on public.categories (user_id, server_updated_at);
create index transactions_pull_idx on public.transactions (user_id, server_updated_at);
create index budgets_pull_idx on public.budgets (user_id, server_updated_at);

create trigger categories_touch before insert or update on public.categories
  for each row execute function public.finora_touch_row();
create trigger transactions_touch before insert or update on public.transactions
  for each row execute function public.finora_touch_row();
create trigger budgets_touch before insert or update on public.budgets
  for each row execute function public.finora_touch_row();

alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;

-- Rows are never hard-deleted by the app (it sets deleted_at), so there is no delete policy.
-- Account deletion removes everything through the auth.users cascade.
do $$
declare
  t text;
begin
  foreach t in array array['categories', 'transactions', 'budgets'] loop
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
