-- SARS coverage: things a company sold (capital gains on the ITR14, 80%).
-- capital_disposals gets company_id: null = a person's own sale (as before),
-- set = the company's sale, seen and changed only by the company's owner.
-- The table is new in Phase 2; the live app doesn't read it.
alter table public.capital_disposals
  add column if not exists company_id uuid references public.companies (id) on delete cascade;

alter table public.capital_disposals drop constraint if exists capital_disposals_company_no_main_home;
alter table public.capital_disposals add constraint capital_disposals_company_no_main_home
  check (company_id is null or kind <> 'main_home');

create index if not exists capital_disposals_company_sold_idx
  on public.capital_disposals (company_id, sold_on) where company_id is not null;

-- A person's own rows only; company rows go through the owner policy.
drop policy if exists "capital_disposals own rows" on public.capital_disposals;
create policy "capital_disposals own rows" on public.capital_disposals
  for all to authenticated
  using (company_id is null and user_id = (select auth.uid()))
  with check (company_id is null and user_id = (select auth.uid()));

drop policy if exists "capital_disposals: company owner manages" on public.capital_disposals;
create policy "capital_disposals: company owner manages" on public.capital_disposals
  for all to authenticated
  using (company_id is not null and public.is_company_owner(company_id))
  with check (company_id is not null and public.is_company_owner(company_id) and user_id = (select auth.uid()));
