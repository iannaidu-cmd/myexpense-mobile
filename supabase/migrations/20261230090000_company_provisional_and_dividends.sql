-- Phase 2, part 5 (company tax): provisional tax payments (C14) and
-- dividends (C17).
--
-- Additive only: two new tables. Nothing in the live app reads them; only
-- the company workspace (phase2_company builds) does.
--
-- Row security: only the company's owner sees and changes these rows. Staff
-- never see company tax figures.

create table if not exists public.provisional_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- NULL = the person's own provisional tax (not used yet); otherwise a company they own.
  company_id uuid references public.companies (id) on delete cascade,
  -- Year of assessment: the calendar year the financial year ends in.
  year_end_year smallint not null check (year_end_year between 2000 and 2100),
  -- 1st, 2nd or the optional 3rd (top-up) payment.
  period smallint not null check (period in (1, 2, 3)),
  amount numeric(14,2) not null check (amount >= 0 and amount <= 9999999999.99),
  paid_on date not null,
  payment_reference text check (payment_reference is null or length(payment_reference) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, company_id, year_end_year, period)
);

create index if not exists provisional_payments_company_idx
  on public.provisional_payments (company_id, year_end_year);

alter table public.provisional_payments enable row level security;

drop policy if exists "provisional_payments: own rows" on public.provisional_payments;
create policy "provisional_payments: own rows" on public.provisional_payments
  for all
  using (user_id = auth.uid() and (company_id is null or public.is_company_owner(company_id)))
  with check (user_id = auth.uid() and (company_id is null or public.is_company_owner(company_id)));

create table if not exists public.dividends (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  recipient_name text not null check (length(trim(recipient_name)) between 1 and 120),
  -- Who receives it decides the dividends tax: a South African resident
  -- company is usually exempt; people and non-residents pay 20% (a tax
  -- treaty can lower it for non-residents).
  recipient_type text not null check (recipient_type in ('sa_person', 'sa_company', 'non_resident')),
  amount numeric(14,2) not null check (amount > 0 and amount <= 9999999999.99),
  paid_on date not null,
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  tax_due_on date not null,
  dtr01_sent_on date,
  tax_paid_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dividends_company_idx on public.dividends (company_id, paid_on desc);

alter table public.dividends enable row level security;

drop policy if exists "dividends: owner manages" on public.dividends;
create policy "dividends: owner manages" on public.dividends
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

-- Keep updated_at current (function from 20261223090000_company_workspace).
drop trigger if exists provisional_payments_touch_updated_at on public.provisional_payments;
create trigger provisional_payments_touch_updated_at
  before update on public.provisional_payments
  for each row execute function public.touch_companies_updated_at();

drop trigger if exists dividends_touch_updated_at on public.dividends;
create trigger dividends_touch_updated_at
  before update on public.dividends
  for each row execute function public.touch_companies_updated_at();
