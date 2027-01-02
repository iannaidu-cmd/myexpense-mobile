-- Phase 2, part 6 (F2 registration helper).
-- profiles.turnover_business_started_on: the day the person's business
--   started trading. SARS asks for it on the TT01, and a new business has
--   two months from it to register.
-- profiles.turnover_tax_applied_on: the day the person says they sent their
--   turnover tax application to SARS. Registration itself stays
--   profiles.turnover_tax_registered_on.
-- Additive and nullable: nothing the live app reads changes.
alter table public.profiles
  add column if not exists turnover_business_started_on date,
  add column if not exists turnover_tax_applied_on date;
