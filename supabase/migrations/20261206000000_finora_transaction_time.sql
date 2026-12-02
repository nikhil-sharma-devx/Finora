-- The time of day a transaction happened, "HH:MM" in IST. Optional: existing rows, imports and older app
-- versions have none, and every date query keeps using occurred_on alone. Only adds a column.

alter table public.transactions
  add column if not exists occurred_time text
  check (occurred_time is null or occurred_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
