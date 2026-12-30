-- Phase 2, part 5 (company tax): payroll returns (C16).
--
-- Additive only: two new tables. Nothing in the live app reads them; only
-- the company workspace (phase2_company builds) does.
--
-- payroll_months: one row per company per month, as the owner entered it.
-- The figures are saved as worked out at the time, so the EMP501 summary
-- shows what was declared even if the tax tables change later.
-- payroll_reconciliations: when the owner sent each EMP501.
--
-- Row security: only the company's owner sees and changes these rows. Staff
-- never see payroll figures.

create table if not exists public.payroll_months (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- The first day of the month the payroll is for.
  month date not null check (extract(day from month) = 1),
  -- Each staff member's gross pay for the month (no names are kept).
  pay_lines numeric(12,2)[] not null default '{}'
    check (cardinality(pay_lines) <= 200 and 0 <= all (pay_lines) and 9999999.99 >= all (pay_lines)),
  gross_pay numeric(14,2) not null check (gross_pay >= 0 and gross_pay <= 9999999999.99),
  staff_count smallint not null check (staff_count between 0 and 200),
  paye numeric(14,2) not null check (paye >= 0 and paye <= 9999999999.99),
  -- true when the owner typed the PAYE from their payroll.
  paye_from_payroll boolean not null default false,
  uif numeric(14,2) not null check (uif >= 0 and uif <= 9999999999.99),
  sdl numeric(14,2) not null check (sdl >= 0 and sdl <= 9999999999.99),
  eti_brought_forward numeric(14,2) not null default 0 check (eti_brought_forward >= 0),
  eti_calculated numeric(14,2) not null default 0 check (eti_calculated >= 0),
  eti_utilised numeric(14,2) not null default 0 check (eti_utilised >= 0),
  amount_paid numeric(14,2) check (amount_paid is null or (amount_paid >= 0 and amount_paid <= 9999999999.99)),
  paid_on date,
  payment_reference text check (payment_reference is null or length(payment_reference) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, month)
);

create index if not exists payroll_months_company_idx on public.payroll_months (company_id, month desc);

alter table public.payroll_months enable row level security;

drop policy if exists "payroll_months: owner manages" on public.payroll_months;
create policy "payroll_months: owner manages" on public.payroll_months
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

create table if not exists public.payroll_reconciliations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- Calendar year the PAYE year ends in (February).
  end_year smallint not null check (end_year between 2000 and 2100),
  kind text not null check (kind in ('interim', 'annual')),
  sent_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, end_year, kind)
);

alter table public.payroll_reconciliations enable row level security;

drop policy if exists "payroll_reconciliations: owner manages" on public.payroll_reconciliations;
create policy "payroll_reconciliations: owner manages" on public.payroll_reconciliations
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

-- Keep updated_at current (function from 20261223090000_company_workspace).
drop trigger if exists payroll_months_touch_updated_at on public.payroll_months;
create trigger payroll_months_touch_updated_at
  before update on public.payroll_months
  for each row execute function public.touch_companies_updated_at();

drop trigger if exists payroll_reconciliations_touch_updated_at on public.payroll_reconciliations;
create trigger payroll_reconciliations_touch_updated_at
  before update on public.payroll_reconciliations
  for each row execute function public.touch_companies_updated_at();

notify pgrst, 'reload schema';
