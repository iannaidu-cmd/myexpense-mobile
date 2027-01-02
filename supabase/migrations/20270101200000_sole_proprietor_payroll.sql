-- SARS coverage: payroll for a sole proprietor with staff. A person who
-- works for themselves and employs people sends SARS the same EMP201 and
-- EMP501 as a company, under their own PAYE number. Their payroll rows carry
-- user_id and no company_id; company rows are unchanged.
--
-- expenses.payroll_month_id: the "Staff costs" expense a sole proprietor's
-- saved payroll month makes (gross pay plus their own UIF share and SDL), so
-- the pay reaches their ITR12 like any other expense. Deleting the month
-- deletes it. Null for every existing expense.
--
-- Additive: nullable columns, and policies that only match rows with no
-- company. The live app reads none of these payroll tables.

-- payroll_months
alter table public.payroll_months add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.payroll_months alter column company_id drop not null;
alter table public.payroll_months drop constraint if exists payroll_months_one_employer;
alter table public.payroll_months add constraint payroll_months_one_employer check ((company_id is null) <> (user_id is null));
alter table public.payroll_months drop constraint if exists payroll_months_user_month_key;
alter table public.payroll_months add constraint payroll_months_user_month_key unique (user_id, month);
drop policy if exists "payroll_months: sole proprietor manages" on public.payroll_months;
create policy "payroll_months: sole proprietor manages" on public.payroll_months
  for all to authenticated
  using (company_id is null and user_id = (select auth.uid()))
  with check (company_id is null and user_id = (select auth.uid()));

-- payroll_reconciliations
alter table public.payroll_reconciliations add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.payroll_reconciliations alter column company_id drop not null;
alter table public.payroll_reconciliations drop constraint if exists payroll_reconciliations_one_employer;
alter table public.payroll_reconciliations add constraint payroll_reconciliations_one_employer check ((company_id is null) <> (user_id is null));
alter table public.payroll_reconciliations drop constraint if exists payroll_reconciliations_user_key;
alter table public.payroll_reconciliations add constraint payroll_reconciliations_user_key unique (user_id, end_year, kind);
drop policy if exists "payroll_reconciliations: sole proprietor manages" on public.payroll_reconciliations;
create policy "payroll_reconciliations: sole proprietor manages" on public.payroll_reconciliations
  for all to authenticated
  using (company_id is null and user_id = (select auth.uid()))
  with check (company_id is null and user_id = (select auth.uid()));

-- payroll_people
alter table public.payroll_people add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.payroll_people alter column company_id drop not null;
alter table public.payroll_people drop constraint if exists payroll_people_one_employer;
alter table public.payroll_people add constraint payroll_people_one_employer check ((company_id is null) <> (user_id is null));
alter table public.payroll_people drop constraint if exists payroll_people_user_key;
alter table public.payroll_people add constraint payroll_people_user_key unique (user_id, name_key);
drop policy if exists "payroll_people: sole proprietor manages" on public.payroll_people;
create policy "payroll_people: sole proprietor manages" on public.payroll_people
  for all to authenticated
  using (company_id is null and user_id = (select auth.uid()))
  with check (company_id is null and user_id = (select auth.uid()));

-- eti_employees (young staff incentive)
alter table public.eti_employees add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.eti_employees alter column company_id drop not null;
alter table public.eti_employees drop constraint if exists eti_employees_one_employer;
alter table public.eti_employees add constraint eti_employees_one_employer check ((company_id is null) <> (user_id is null));
create index if not exists eti_employees_user_idx on public.eti_employees (user_id) where user_id is not null;
drop policy if exists "eti_employees: sole proprietor manages" on public.eti_employees;
create policy "eti_employees: sole proprietor manages" on public.eti_employees
  for all to authenticated
  using (company_id is null and user_id = (select auth.uid()))
  with check (company_id is null and user_id = (select auth.uid()));

-- expenses: the Staff costs expense a sole proprietor's payroll month makes
alter table public.expenses add column if not exists payroll_month_id uuid references public.payroll_months (id) on delete cascade;
create unique index if not exists expenses_payroll_month_idx on public.expenses (payroll_month_id) where payroll_month_id is not null;
