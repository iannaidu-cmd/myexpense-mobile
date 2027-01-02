-- Phase 2, part 5: answers to the turnover tax check (C4) and the special
-- economic zone check (C10), kept on the company so the tax breaks list (C6)
-- shows each result and "Change my answers" opens on what was given.
-- Additive and nullable: nothing the live app reads changes.
alter table public.companies
  add column if not exists turnover_tax_answers jsonb,
  add column if not exists sez_check jsonb;
