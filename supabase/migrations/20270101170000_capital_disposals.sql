-- SARS coverage: things a person sold (capital gains tax on the ITR12).
-- One row per sale. The tax year comes from sold_on (1 March to end of
-- February); the rules are in lib/capitalGains.ts. People only: companies
-- are not covered by this table. New table, nothing the live app reads.
create table if not exists public.capital_disposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('shares', 'crypto', 'property', 'main_home', 'business_asset', 'other')),
  description text not null check (char_length(trim(description)) between 1 and 80),
  acquired_on date,
  sold_on date not null,
  proceeds numeric(14,2) not null check (proceeds >= 0 and proceeds <= 9999999999.99),
  base_cost numeric(14,2) not null check (base_cost >= 0 and base_cost <= 9999999999.99),
  selling_costs numeric(14,2) not null default 0 check (selling_costs >= 0 and selling_costs <= 9999999999.99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (acquired_on is null or acquired_on <= sold_on)
);

create index if not exists capital_disposals_user_sold_idx on public.capital_disposals (user_id, sold_on);

alter table public.capital_disposals enable row level security;

drop policy if exists "capital_disposals own rows" on public.capital_disposals;
create policy "capital_disposals own rows" on public.capital_disposals
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop trigger if exists capital_disposals_touch_updated_at on public.capital_disposals;
create trigger capital_disposals_touch_updated_at
  before update on public.capital_disposals
  for each row execute function public.touch_companies_updated_at();
