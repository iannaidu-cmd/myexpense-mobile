-- SARS coverage: the ITR14 balance sheet. The company's year-end balances
-- from its annual financial statements, typed in by the owner, one row per
-- company per financial year end. values: whole rands by field key
-- (lib/balanceSheet.ts); descriptions: the text SARS asks for with the
-- "Other ..." fields. Only the company's owner sees or changes these rows.
-- New table: the live app doesn't read it.
create table if not exists public.company_balance_sheets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  year_end date not null,
  values jsonb not null default '{}'::jsonb check (jsonb_typeof(values) = 'object'),
  descriptions jsonb not null default '{}'::jsonb check (jsonb_typeof(descriptions) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, year_end)
);

alter table public.company_balance_sheets enable row level security;

drop policy if exists "company_balance_sheets: owner manages" on public.company_balance_sheets;
create policy "company_balance_sheets: owner manages" on public.company_balance_sheets
  for all to authenticated
  using (public.is_company_owner(company_id))
  with check (public.is_company_owner(company_id));

drop trigger if exists company_balance_sheets_touch_updated_at on public.company_balance_sheets;
create trigger company_balance_sheets_touch_updated_at
  before update on public.company_balance_sheets
  for each row execute function public.touch_companies_updated_at();
