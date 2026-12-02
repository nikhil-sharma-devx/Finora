-- Accounts (bank, credit card, cash, wallet), transfers between them, and
-- credit card statements. Same conventions as the first migration: (user_id, id)
-- keys, server-stamped server_updated_at, last-write-wins on updated_at, RLS.

create table public.accounts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 60),
  type text not null check (type in ('bank', 'credit_card', 'cash', 'wallet')),
  institution text not null default '' check (char_length(institution) <= 60),
  last4 text check (last4 ~ '^[0-9]{4}$'), -- never a full card or account number
  opening_balance_minor bigint not null default 0,
  credit_limit_minor bigint check (credit_limit_minor > 0),
  statement_day smallint check (statement_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  color text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.card_statements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  account_id text not null,
  statement_date date not null,
  amount_minor bigint check (amount_minor >= 0),
  min_due_minor bigint check (min_due_minor >= 0),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- Transfers between accounts have no category.
alter table public.transactions
  add column account_id text,
  add column to_account_id text,
  alter column category_id drop not null,
  drop constraint transactions_kind_check,
  add constraint transactions_kind_check check (kind in ('expense', 'income', 'transfer')),
  add constraint transactions_category_required check (kind = 'transfer' or category_id is not null);

create index accounts_pull_idx on public.accounts (user_id, server_updated_at);
create index card_statements_pull_idx on public.card_statements (user_id, server_updated_at);

create trigger accounts_touch before insert or update on public.accounts
  for each row execute function public.finora_touch_row();
create trigger card_statements_touch before insert or update on public.card_statements
  for each row execute function public.finora_touch_row();

alter table public.accounts enable row level security;
alter table public.card_statements enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'card_statements'] loop
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
