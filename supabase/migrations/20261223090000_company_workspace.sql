-- Phase 2, part 3 (company core): the company workspace.
--
-- Additive only. Existing rows keep company_id NULL, which means "personal",
-- so every current screen and total reads exactly what it did. The live app
-- filters company_id IS NULL on its personal queries (services/*) from the
-- over-the-air update that ships with this migration.
--
-- Row security: an owner sees and changes their own companies; members see
-- the companies they belong to. Staff access to company records comes with
-- team and claims (part 4).

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  entity_type text not null default 'pty' check (entity_type in ('pty', 'cc')),
  registration_number text,
  income_tax_number text,
  vat_number text,
  year_end_month smallint not null default 2 check (year_end_month between 1 and 12),
  staff_band text check (staff_band in ('just_me', '2_5', '6_20', '21_50', 'over_50')),
  plan text,
  turnover_tax_registered boolean not null default false,
  -- Small business corporation answers (C1 step 3, C3). NULL = skipped.
  owners_all_people boolean,
  owners_hold_other_shares boolean,
  investment_or_personal_services_over_20pct boolean,
  sbc_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists companies_owner_idx on public.companies (owner_id);

create table if not exists public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  invited_email text,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  status text not null default 'invited' check (status in ('invited', 'active', 'left')),
  shares_logbook boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, user_id)
);

create index if not exists company_members_user_idx on public.company_members (user_id);

-- Is the signed-in person the owner of this company? security definer so the
-- policies below don't recurse through each other.
create or replace function public.is_company_owner(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.companies c where c.id = cid and c.owner_id = auth.uid());
$$;

create or replace function public.is_company_member(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

alter table public.companies enable row level security;
alter table public.company_members enable row level security;

drop policy if exists "companies: owner manages" on public.companies;
create policy "companies: owner manages" on public.companies
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "companies: members read" on public.companies;
create policy "companies: members read" on public.companies
  for select using (public.is_company_member(id));

drop policy if exists "company_members: owner manages" on public.company_members;
create policy "company_members: owner manages" on public.company_members
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

drop policy if exists "company_members: see own row" on public.company_members;
create policy "company_members: see own row" on public.company_members
  for select using (user_id = auth.uid());

-- Keep updated_at current.
create or replace function public.touch_companies_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists companies_touch_updated_at on public.companies;
create trigger companies_touch_updated_at
  before update on public.companies
  for each row execute function public.touch_companies_updated_at();

-- Company records live in the same tables as personal ones. NO ACTION: a
-- company with records can't be deleted on its own, and its rows can never
-- fall back into personal totals. It is checked at the end of the statement,
-- so deleting the whole account (which cascades both) still works.
alter table public.expenses
  add column if not exists company_id uuid references public.companies (id) on delete no action;
alter table public.income
  add column if not exists company_id uuid references public.companies (id) on delete no action;

create index if not exists expenses_company_idx on public.expenses (company_id) where company_id is not null;
create index if not exists income_company_idx on public.income (company_id) where company_id is not null;

-- A record can only be tagged with a company its owner owns.
create or replace function public.check_record_company()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is not null and not exists (
    select 1 from public.companies c where c.id = new.company_id and c.owner_id = new.user_id
  ) then
    raise exception 'company_id does not belong to this user';
  end if;
  return new;
end;
$$;

drop trigger if exists expenses_check_company on public.expenses;
create trigger expenses_check_company
  before insert or update of company_id, user_id on public.expenses
  for each row execute function public.check_record_company();

drop trigger if exists income_check_company on public.income;
create trigger income_check_company
  before insert or update of company_id, user_id on public.income
  for each row execute function public.check_record_company();
