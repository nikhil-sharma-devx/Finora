-- Recurring transactions and bill reminders, learned categories, savings goals
-- and loans. Same conventions as earlier migrations.

create table public.recurring_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('expense', 'income', 'transfer')),
  amount_minor bigint not null check (amount_minor > 0),
  category_id text,
  account_id text,
  to_account_id text,
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  anchor_date date not null,
  end_date date,
  next_due date,
  mode text not null check (mode in ('auto', 'remind')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  check (kind = 'transfer' or category_id is not null)
);

create table public.category_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  merchant_key text not null check (char_length(merchant_key) <= 80),
  kind text not null check (kind in ('expense', 'income')),
  category_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 60),
  icon text not null,
  color text not null,
  target_minor bigint not null check (target_minor > 0),
  target_date date,
  saved_minor bigint not null default 0 check (saved_minor >= 0),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.loans (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 60),
  lender text not null default '' check (char_length(lender) <= 60),
  principal_minor bigint not null check (principal_minor > 0),
  annual_rate_bp integer not null check (annual_rate_bp between 0 and 10000),
  tenure_months integer not null check (tenure_months between 1 and 600),
  first_emi_date date not null,
  account_id text,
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
  foreach t in array array['recurring_rules', 'category_rules', 'goals', 'loans'] loop
    execute format('create index %I on public.%I (user_id, server_updated_at)', t || '_pull_idx', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.finora_touch_row()', t || '_touch', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
