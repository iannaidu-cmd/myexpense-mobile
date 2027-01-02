-- Phase 2, part 6 (F2, F3): turnover tax for people who work for themselves.
-- profiles.turnover_tax_answers: the answers to the personal turnover tax
--   check, so the Tax breaks list shows the result and "Change my answers"
--   opens on what was given.
-- profiles.turnover_tax_registered_on: the date the person says they were
--   registered for turnover tax. Set = the app works out turnover tax
--   instead of normal income tax on business income (F3).
-- income.professional_service: the person marked this payment as being for
--   professional services (consulting, IT, law and so on). The check uses it
--   to show what share of income is professional services.
-- Additive and nullable: nothing the live app reads changes.
alter table public.profiles
  add column if not exists turnover_tax_answers jsonb,
  add column if not exists turnover_tax_registered_on date;

alter table public.income
  add column if not exists professional_service boolean;
