-- Account balances are anchored to the date they were entered (see the app's
-- accounts repository). Both columns are nullable so older app versions, which
-- do not send them, keep syncing; null means "the balance applies before every
-- transaction" (the previous behaviour).
alter table public.accounts
  add column balance_as_of date,
  add column balance_set_at timestamptz;
