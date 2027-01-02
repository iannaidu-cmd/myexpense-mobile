-- Phase 2, extra 4: a self-employed person's own asset list.
--
-- The assets table (20261230100000) is read only by Phase 2 screens behind
-- flags; nothing live reads it. A row now belongs to a company (company_id)
-- or to a person (user_id, company_id null), never both.
-- - business_use: the work share of a personal asset (a laptop also used at
--   home). Company assets stay at 1.
-- - expense_id: the expense the asset was bought with. With the flag on, a
--   linked expense is claimed through the asset's allowance, not in full.
-- - Small business assets (s12E) and special economic zone buildings (s12S)
--   are for companies only.

alter table public.assets alter column company_id drop not null;

alter table public.assets
  add column if not exists user_id uuid references auth.users (id) on delete cascade,
  add column if not exists business_use numeric(4,3) not null default 1
    check (business_use > 0 and business_use <= 1),
  add column if not exists expense_id uuid references public.expenses (id) on delete set null;

alter table public.assets drop constraint if exists assets_owner_check;
alter table public.assets add constraint assets_owner_check
  check ((company_id is null) <> (user_id is null));

alter table public.assets drop constraint if exists assets_personal_class_check;
alter table public.assets add constraint assets_personal_class_check
  check (company_id is not null or asset_class not in ('small_business', 'sez_building'));

create index if not exists assets_user_idx on public.assets (user_id, in_use_on) where user_id is not null;
create unique index if not exists assets_expense_unique on public.assets (expense_id) where expense_id is not null;

drop policy if exists "assets: own personal rows" on public.assets;
create policy "assets: own personal rows" on public.assets
  for all using (company_id is null and user_id = auth.uid())
  with check (company_id is null and user_id = auth.uid());
