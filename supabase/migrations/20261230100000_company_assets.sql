-- Phase 2, part 5 (company tax): the asset register (C5).
--
-- Additive only: one new table. Only the company workspace reads it. The
-- allowance method is worked out when the asset is saved (lib/assets.ts) and
-- kept with it, so a later change to the small business check never changes
-- how an asset already in use is claimed.

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  asset_class text not null check (asset_class in (
    'small_business', 'low_value', 'manufacturing', 'commercial_building',
    'renewable', 'sez_building', 'udz_building', 'other')),
  method text not null check (method in (
    'full', 's12e_50_30_20', 's12b_50_30_20', 's12c_new', 's12c_used',
    's13quin', 's12s', 's13quat', 'wear_and_tear')),
  cost numeric(14,2) not null check (cost > 0 and cost <= 9999999999.99),
  in_use_on date not null,
  useful_life_years smallint check (useful_life_years is null or useful_life_years between 1 and 50),
  sold_on date,
  sold_for numeric(14,2) check (sold_for is null or sold_for >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (method <> 'wear_and_tear' or useful_life_years is not null),
  check (sold_on is null or sold_on >= in_use_on)
);

create index if not exists assets_company_idx on public.assets (company_id, in_use_on);

alter table public.assets enable row level security;

drop policy if exists "assets: owner manages" on public.assets;
create policy "assets: owner manages" on public.assets
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

drop trigger if exists assets_touch_updated_at on public.assets;
create trigger assets_touch_updated_at
  before update on public.assets
  for each row execute function public.touch_companies_updated_at();
