-- C7 company details: the assessed loss from last year's SARS assessment
-- (lowers this year's taxable income) and when turnover tax registration began.
alter table public.companies
  add column if not exists assessed_loss numeric(14,2) check (assessed_loss is null or assessed_loss >= 0),
  add column if not exists turnover_tax_since date;
