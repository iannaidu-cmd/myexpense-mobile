-- SARS coverage: tax taken off overseas on dividends and interest from
-- overseas (credit under s6quat). Additive and nullable: existing rows and
-- the live app are unchanged (only phase2_breaks builds send it).
alter table public.income
  add column if not exists foreign_tax_paid numeric(12,2)
    check (foreign_tax_paid is null or foreign_tax_paid >= 0);
