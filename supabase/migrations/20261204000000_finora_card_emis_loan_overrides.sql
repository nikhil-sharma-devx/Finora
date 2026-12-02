-- Credit card EMIs: a purchase (or an EMI already running) billed in monthly
-- instalments on the card. Same conventions as earlier migrations: composite
-- key per user, own-rows RLS, server timestamp for incremental pull.

create table public.card_emis (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  account_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  principal_minor bigint not null check (principal_minor > 0),
  tenure_months integer not null check (tenure_months between 1 and 60),
  annual_rate_bp integer not null default 0 check (annual_rate_bp between 0 and 10000),
  processing_fee_minor bigint not null default 0 check (processing_fee_minor >= 0),
  first_bill_date date not null,
  start_date date not null,
  purchase_tx_id text,
  completed_notified integer not null default 0 check (completed_notified in (0, 1)),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index card_emis_pull_idx on public.card_emis (user_id, server_updated_at);
create trigger card_emis_touch before insert or update on public.card_emis
  for each row execute function public.finora_touch_row();

alter table public.card_emis enable row level security;
create policy "own rows: select" on public.card_emis for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.card_emis for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.card_emis for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.card_emis to authenticated;
revoke all on public.card_emis from anon;

-- Loan instalments the user changed (e.g. a credit line that bills different amounts some months):
-- JSON object of instalment number -> amount in minor units. Nullable, so older app versions keep syncing.
alter table public.loans add column emi_overrides text check (char_length(emi_overrides) <= 8000);
