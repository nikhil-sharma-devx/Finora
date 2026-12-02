-- Daily recurring items (auto fare, milk, newspaper), and per-card preferences: the share of the limit the
-- user is comfortable using (for "Can I afford it?") and reward points. Only adds things: existing rows and
-- older app versions are unaffected. Same conventions as earlier migrations: composite key per user,
-- own-rows RLS, server timestamp for incremental pull. Written to be safe to re-run.

alter table public.recurring_rules drop constraint if exists recurring_rules_frequency_check;
alter table public.recurring_rules
  add constraint recurring_rules_frequency_check
  check (frequency in ('daily', 'weekly', 'monthly', 'quarterly', 'yearly'));

create table if not exists public.card_settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The card's account id.
  id text not null,
  comfort_limit_pct integer check (comfort_limit_pct between 1 and 100),
  reward_points bigint check (reward_points >= 0),
  reward_points_as_of date,
  earn_rate_x100 integer check (earn_rate_x100 between 0 and 100000),
  point_value_x100 integer check (point_value_x100 between 0 and 1000000),
  expiring_points bigint check (expiring_points >= 0),
  points_expire_on date,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index if not exists card_settings_pull_idx on public.card_settings (user_id, server_updated_at);
drop trigger if exists card_settings_touch on public.card_settings;
create trigger card_settings_touch before insert or update on public.card_settings
  for each row execute function public.finora_touch_row();

alter table public.card_settings enable row level security;
drop policy if exists "own rows: select" on public.card_settings;
create policy "own rows: select" on public.card_settings for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own rows: insert" on public.card_settings;
create policy "own rows: insert" on public.card_settings for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "own rows: update" on public.card_settings;
create policy "own rows: update" on public.card_settings for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.card_settings to authenticated;
revoke all on public.card_settings from anon;
