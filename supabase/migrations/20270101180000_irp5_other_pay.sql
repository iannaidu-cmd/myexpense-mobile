-- SARS coverage: the rest of the taxable pay on an IRP5 (Phase 2 employees).
-- other_taxable: bonus, commission, overtime and other taxable allowances
--   (codes 3605, 3606, 3607, 3713 and similar) and fringe benefits other than
--   a company car (3801 to 3899, except 3802).
-- car_benefit: the company car fringe benefit (3802). Kept apart because a
--   logbook of work trips can lower it on the ITR12.
-- Both count as taxable income. Additive with defaults: the live app keeps
-- IRP5s on the phone and never reads these.
alter table public.irp5_certificates
  add column if not exists other_taxable numeric(14,2) not null default 0 check (other_taxable >= 0),
  add column if not exists car_benefit numeric(14,2) not null default 0 check (car_benefit >= 0);
