-- C12 company VAT: which two-month VAT periods the company files for
-- (A ends on odd months: Feb-Mar, Apr-May...; B on even: Jan-Feb, Mar-Apr...),
-- as profiles.vat_category
-- does for a person. Additive; nothing reads it outside the company workspace.
alter table public.companies
  add column if not exists vat_category text
  check (vat_category is null or vat_category in ('A', 'B'));
