-- Receipt photos (a file name on transactions; the photos live in a private
-- Storage bucket, one folder per user) and shared expenses (people, splits,
-- their shares, and settlements). Same conventions as earlier migrations.

alter table public.transactions add column receipt text check (char_length(receipt) <= 100);

create table public.people (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.splits (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null check (char_length(title) between 1 and 120),
  occurred_on date not null,
  total_minor bigint not null check (total_minor > 0),
  my_share_minor bigint not null check (my_share_minor >= 0),
  paid_by text not null,
  category_id text,
  account_id text,
  expense_tx_id text,
  lent_tx_id text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.split_shares (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  split_id text not null,
  person_id text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.settlements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  person_id text not null,
  amount_minor bigint not null check (amount_minor <> 0),
  occurred_on date not null,
  account_id text,
  transfer_tx_id text,
  note text not null default '' check (char_length(note) <= 500),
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
  foreach t in array array['people', 'splits', 'split_shares', 'settlements'] loop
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

-- Private bucket for receipt photos: JPEGs up to 5 MB, readable only by their owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- Each user may only touch files under their own folder: receipts/{user id}/...
create policy "receipts: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "receipts: own folder upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "receipts: own folder replace" on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "receipts: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
