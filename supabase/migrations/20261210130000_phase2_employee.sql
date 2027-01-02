-- Phase 2 (employee): IRP5s move off the phone, the travel check, and the
-- working-abroad inputs.
--
-- Additive only. Nothing live users rely on reads these tables or columns:
-- the screens that use them sit behind the phase2_employee flag, which
-- production builds don't set.

-- ── IRP5 certificates, one row per certificate ───────────────────────────────
-- Until now IRP5s lived only on the phone (AsyncStorage), so PAYE was lost on
-- a new phone. The app copies those local entries in here once.
create table if not exists public.irp5_certificates (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id) on delete cascade,
  tax_year              text not null,
  employer_name         text not null,
  certificate_ref       text,
  gross_income          numeric(12, 2) not null default 0 check (gross_income >= 0),   -- 3601
  paye                  numeric(12, 2) not null default 0 check (paye >= 0),           -- 4102
  uif                   numeric(12, 2) not null default 0 check (uif >= 0),            -- 4141
  pension               numeric(12, 2) not null default 0 check (pension >= 0),        -- 4001/4003
  -- 3701 = travel allowance, 3702 = reimbursive travel allowance. NULL = none.
  travel_allowance_code text check (travel_allowance_code in ('3701', '3702')),
  travel_allowance      numeric(12, 2) not null default 0 check (travel_allowance >= 0),
  period_start          date,
  period_end            date,
  -- The income row this certificate created (salary + travel allowance).
  income_id             uuid references public.income(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

alter table public.irp5_certificates enable row level security;
alter table public.irp5_certificates force row level security;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'irp5_certificates'
    and policyname = 'Users can manage their own IRP5s'
  ) then
    create policy "Users can manage their own IRP5s"
      on public.irp5_certificates
      for all
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

create index if not exists irp5_certificates_user_year_idx
  on public.irp5_certificates(user_id, tax_year);

-- ── Travel check (B1/B2) and side income, on the profile ─────────────────────
-- All NULL until the employee answers.
alter table public.profiles
  add column if not exists travel_allowance_type text
    check (travel_allowance_type in ('fixed', 'reimbursive', 'none')),
  add column if not exists commission_over_half boolean,
  add column if not exists has_company_car boolean,
  add column if not exists travel_check_tax_year text,
  add column if not exists has_side_income boolean;

-- ── Working abroad (B7b), per tax year ───────────────────────────────────────
alter table public.tax_liability_estimates
  add column if not exists days_abroad integer check (days_abroad is null or days_abroad between 0 and 366),
  add column if not exists longest_stretch_abroad integer check (longest_stretch_abroad is null or longest_stretch_abroad between 0 and 366),
  add column if not exists foreign_employment_income numeric(12, 2)
    check (foreign_employment_income is null or foreign_employment_income >= 0);
