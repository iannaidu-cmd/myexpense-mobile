-- Phase 2, part 6 (F12 follow-up).
-- tax_liability_estimates.closing_stock: the cost of stock and materials the
--   person still had on the last day of the tax year. It is taken off this
--   year's Cost of Sales and becomes next year's opening stock (s22).
-- tax_liability_estimates.assessed_loss_ring_fenced: SARS ring-fenced last
--   year's loss (s20A, shown on the ITA34), so it can only come off profit
--   from the same business, not salary or other income.
-- Additive and nullable: nothing the live app reads changes.
alter table public.tax_liability_estimates
  add column if not exists closing_stock numeric(14, 2)
    check (closing_stock is null or closing_stock >= 0),
  add column if not exists assessed_loss_ring_fenced boolean;
