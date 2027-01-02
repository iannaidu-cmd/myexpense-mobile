-- Phase 2, SARS coverage: each staff member's pay details per payroll month
-- (bonus, commission, overtime, travel allowance, benefits, pension, annuity
-- and medical aid), in the same order as pay_lines, so staff IRP5s carry the
-- right SARS codes. Additive only: existing rows get an empty list.
alter table public.payroll_months
  add column if not exists pay_line_parts jsonb not null default '[]'::jsonb;

alter table public.payroll_months
  drop constraint if exists payroll_months_pay_line_parts_is_array;
alter table public.payroll_months
  add constraint payroll_months_pay_line_parts_is_array check (jsonb_typeof(pay_line_parts) = 'array');
