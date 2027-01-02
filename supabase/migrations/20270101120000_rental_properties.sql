-- Phase 2, extra 2: rental property. Rent received and the costs of a
-- property, declared per property in the ITR12 "Local Rental Income" section
-- (Rental Income, then Agency Fees ... Insurance, Taxable Profit/Loss).
-- rental_properties: the person's own properties (name only). People only:
--   companies report rent on the ITR14 from their own income.
-- income.rental_property_id / expenses.rental_property_id: the property a
--   rent payment or a rental cost belongs to. Set to null if the property is
--   deleted, so no money record is ever lost.
-- Additive and nullable: nothing the live app reads changes.
create table if not exists public.rental_properties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create index if not exists rental_properties_user_id_idx on public.rental_properties (user_id);

alter table public.rental_properties enable row level security;

drop policy if exists "rental_properties own rows" on public.rental_properties;
create policy "rental_properties own rows" on public.rental_properties
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.income
  add column if not exists rental_property_id uuid references public.rental_properties(id) on delete set null;

alter table public.expenses
  add column if not exists rental_property_id uuid references public.rental_properties(id) on delete set null;

create index if not exists income_rental_property_id_idx
  on public.income (rental_property_id) where rental_property_id is not null;

create index if not exists expenses_rental_property_id_idx
  on public.expenses (rental_property_id) where rental_property_id is not null;
