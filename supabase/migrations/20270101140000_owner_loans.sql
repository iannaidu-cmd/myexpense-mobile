-- Phase 2, extra 3: loans between a company and its owners.
-- owner_loans: one loan account per person and direction.
--   direction 'company_lent': the company lent money to an owner (an asset
--     of the company). If the owner pays less than SARS's official rate of
--     interest, the interest they don't pay is a deemed dividend (s64E(4),
--     when the loan is because of their shares) or a fringe benefit taxed
--     through payroll (Seventh Schedule, when it is because of their job).
--   direction 'owner_lent': an owner lent money to the company (a liability).
--   reason: 'shares' or 'employment' (only for company_lent).
--   resident: lives in South Africa. Decides "Connected (Local)" or
--     "(Foreign)" on the ITR14, and the deemed dividend only applies to
--     residents.
--   interest_rate: yearly % the loan charges; 0 = interest-free.
-- owner_loan_entries: money lent (positive) or paid back (negative) on a date.
-- Only the company's owner can see or change them. New tables only: the
-- live app never reads them.
create table if not exists public.owner_loans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  person_name text not null check (char_length(person_name) between 1 and 80),
  direction text not null check (direction in ('company_lent', 'owner_lent')),
  reason text check (reason is null or reason in ('shares', 'employment')),
  resident boolean not null default true,
  interest_rate numeric(6, 3) not null default 0 check (interest_rate >= 0 and interest_rate <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists owner_loans_company_idx on public.owner_loans (company_id);

create table if not exists public.owner_loan_entries (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.owner_loans(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  on_date date not null,
  amount numeric(14, 2) not null check (amount <> 0),
  note text check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now()
);

create index if not exists owner_loan_entries_loan_idx on public.owner_loan_entries (loan_id, on_date);

alter table public.owner_loans enable row level security;
alter table public.owner_loan_entries enable row level security;

drop policy if exists "owner_loans: owner manages" on public.owner_loans;
create policy "owner_loans: owner manages" on public.owner_loans
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

drop policy if exists "owner_loan_entries: owner manages" on public.owner_loan_entries;
create policy "owner_loan_entries: owner manages" on public.owner_loan_entries
  for all using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

drop trigger if exists owner_loans_touch_updated_at on public.owner_loans;
create trigger owner_loans_touch_updated_at
  before update on public.owner_loans
  for each row execute function public.touch_companies_updated_at();
