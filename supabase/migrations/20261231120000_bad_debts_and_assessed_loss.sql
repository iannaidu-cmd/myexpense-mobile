-- Phase 2, part 6 (F12): new expense categories and loss from last year.
-- expenses.bad_debt_income_id: a "Bad debts" expense written off against an
--   income entry the person already added. Only income already counted can
--   become a bad debt (s11(i)), so the app caps the amount at what is still
--   open on that income entry. Set to null if the income entry is deleted.
-- tax_liability_estimates.assessed_loss_brought_forward: the assessed loss
--   carried forward on last year's SARS assessment (ITA34). It lowers the
--   income the estimate taxes. The ITR12 has no field for it: SARS applies
--   it from its own records.
-- Additive and nullable: nothing the live app reads changes.
alter table public.expenses
  add column if not exists bad_debt_income_id uuid references public.income(id) on delete set null;

create index if not exists expenses_bad_debt_income_id_idx
  on public.expenses (bad_debt_income_id)
  where bad_debt_income_id is not null;

alter table public.tax_liability_estimates
  add column if not exists assessed_loss_brought_forward numeric(14, 2)
    check (assessed_loss_brought_forward is null or assessed_loss_brought_forward >= 0);
