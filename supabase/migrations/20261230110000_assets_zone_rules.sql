-- Phase 2, part 5 (C5): SARS limits on zone buildings, checked against
-- SARS's published guides on 30 Dec 2026 (see lib/assets.ts).
--
-- The assets table is new (20261230100000) and nothing live reads it.
-- - Three more urban development zone methods (improvement, low-cost new,
--   low-cost improvement).
-- - cost_share: an urban development zone building bought from a developer
--   is claimed on 55% (new) or 30% (improved) of the price.
-- - udz_kind and sez_zone keep the owner's answers for the form.

alter table public.assets drop constraint if exists assets_method_check;
alter table public.assets add constraint assets_method_check check (method in (
  'full', 's12e_50_30_20', 's12b_50_30_20', 's12c_new', 's12c_used',
  's13quin', 's12s', 's13quat', 's13quat_improvement', 's13quat_lowcost_new',
  's13quat_lowcost_improvement', 'wear_and_tear'));

alter table public.assets
  add column if not exists cost_share numeric(4,3) not null default 1
    check (cost_share in (1, 0.55, 0.3)),
  add column if not exists udz_kind text
    check (udz_kind is null or udz_kind in ('new', 'improvement', 'lowcost_new', 'lowcost_improvement')),
  add column if not exists sez_zone text
    check (sez_zone is null or sez_zone in ('Coega', 'Dube Tradeport', 'East London', 'Maluti-a-Phofung', 'Richards Bay', 'Saldanha Bay'));
