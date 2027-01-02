-- Phase 2, part 6 (extra: interest exemption).
-- tax_liability_estimates.other_interest: the part of the typed "Other
--   income" that is interest earned in South Africa. With interest added as
--   income, it gets the yearly tax-free amount (s10(1)(i)).
-- Additive and nullable: nothing the live app reads changes.
alter table public.tax_liability_estimates
  add column if not exists other_interest numeric(14, 2)
    check (other_interest is null or other_interest >= 0);
