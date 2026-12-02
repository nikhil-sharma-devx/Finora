-- App 1.5-1.9: backup of the tool tables (reimbursements, credit scores, think-it-over items,
-- worth-it answers, weekly journal, year snapshots) and of the processing-fee columns added to
-- card EMIs and loans. Same conventions as earlier migrations: composite key per user, own-rows
-- RLS, server timestamp for incremental pull. New columns have defaults, so older apps keep syncing.

alter table public.card_emis
  add column if not exists processing_fee_mode text not null default 'first'
  check (processing_fee_mode in ('first', 'spread'));

alter table public.loans
  add column if not exists processing_fee_minor bigint not null default 0 check (processing_fee_minor >= 0),
  add column if not exists processing_fee_mode text not null default 'first'
  check (processing_fee_mode in ('first', 'spread'));

create table public.reimbursements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null check (char_length(title) between 1 and 200),
  amount_minor bigint not null check (amount_minor > 0),
  claimed_on date not null,
  status text not null default 'pending' check (status in ('pending', 'received')),
  received_on date,
  tx_id text,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.credit_scores (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  score integer not null check (score between 300 and 900),
  recorded_on date not null,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.cooldown_items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 200),
  amount_minor bigint not null check (amount_minor > 0),
  note text not null default '' check (char_length(note) <= 1000),
  wanted_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'bought', 'skipped')),
  resolved_at timestamptz,
  notification_id text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.worth_it_reviews (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  transaction_id text not null,
  answer text not null check (answer in ('yes', 'meh', 'no')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.journal_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  week_start date not null,
  spent_on text not null default '' check (char_length(spent_on) <= 2000),
  feeling text not null default '' check (char_length(feeling) <= 2000),
  mood text not null default '' check (char_length(mood) <= 100),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.snapshots (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  label text not null check (char_length(label) between 1 and 200),
  taken_on date not null,
  data text not null check (char_length(data) <= 200000),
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
  foreach t in array array['reimbursements', 'credit_scores', 'cooldown_items', 'worth_it_reviews', 'journal_entries', 'snapshots']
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
