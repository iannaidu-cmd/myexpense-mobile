-- SARS coverage: each staff member's year-end tax certificate (IRP5 or
-- IT3(a)) figures for the EMP501.
-- payroll_months.pay_line_names: the name on each pay line, in the same
-- order as pay_lines. Empty for months saved before this change.
-- payroll_people: the ID and tax numbers SARS needs on each certificate,
-- one row per person per company, matched to pay lines by name.
-- Only the company's owner sees or changes these rows. Additive: the live
-- app doesn't read either.
alter table public.payroll_months
  add column if not exists pay_line_names text[] not null default '{}';

alter table public.payroll_months
  drop constraint if exists payroll_months_pay_line_names_check;
alter table public.payroll_months
  add constraint payroll_months_pay_line_names_check check (cardinality(pay_line_names) <= 200);

create table if not exists public.payroll_people (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  name_key text generated always as (lower(btrim(full_name))) stored,
  -- South African ID number, or a passport number for someone without one.
  id_number text check (id_number is null or id_number ~ '^[A-Za-z0-9]{6,20}$'),
  tax_number text check (tax_number is null or tax_number ~ '^[0-9]{10}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, name_key)
);

alter table public.payroll_people enable row level security;

drop policy if exists "payroll_people: owner manages" on public.payroll_people;
create policy "payroll_people: owner manages" on public.payroll_people
  for all to authenticated
  using (public.is_company_owner(company_id))
  with check (public.is_company_owner(company_id));

drop trigger if exists payroll_people_touch_updated_at on public.payroll_people;
create trigger payroll_people_touch_updated_at
  before update on public.payroll_people
  for each row execute function public.touch_companies_updated_at();
