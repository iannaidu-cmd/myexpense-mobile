-- Phase 2, part 4: team and claims (D1 to D8) and the young staff incentive
-- (D7, L6).
--
-- Additive only. New tables (claims, eti_employees), new functions, and
-- wider checks on company_members (which only holds Phase 2 test rows). No
-- policy on a live table (expenses, mileage_trips, profiles) changes: the
-- company reads a shared trip log and a claim's slip only through security
-- definer functions and the company-team edge function, which check
-- membership first.
--
-- Plan limits (lib/companyPlans.ts PLAN_INFO): Starter 3 people, Growth 15,
-- Plus 50, counting the owner and open invites. Staff claims and the young
-- staff incentive need Growth. The plan is read from the owner's profile
-- (written by the revenuecat-webhook), never from anything the app sends.
-- Developer accounts (profiles.is_dev_user) count as Plus, as in the app.

-- ── company_members: admin role, declined invites, dates ─────────────────────

alter table public.company_members drop constraint if exists company_members_role_check;
alter table public.company_members add constraint company_members_role_check
  check (role in ('owner', 'admin', 'staff'));

alter table public.company_members drop constraint if exists company_members_status_check;
alter table public.company_members add constraint company_members_status_check
  check (status in ('invited', 'active', 'left', 'declined'));

alter table public.company_members
  add column if not exists invited_at timestamptz not null default now(),
  add column if not exists joined_at timestamptz,
  add column if not exists invited_by uuid references auth.users (id) on delete set null;

-- One open invite or membership per email per company.
create unique index if not exists company_members_open_email_idx
  on public.company_members (company_id, lower(invited_email))
  where invited_email is not null and status in ('invited', 'active');

-- ── Plan helpers ─────────────────────────────────────────────────────────────

-- The company's plan as the owner bought it, or NULL. Answers for the owner
-- and the company's active members only.
create or replace function public.company_plan_of(cid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p.is_dev_user then 'plus'
    when p.company_plan is not null
      and (p.company_plan_expires_at is null or p.company_plan_expires_at > now())
      then p.company_plan
    else null
  end
  from public.companies c
  join public.profiles p on p.id = c.owner_id
  where c.id = cid
    and (c.owner_id = auth.uid() or public.is_company_member(cid));
$$;

create or replace function public.plan_rank(plan text)
returns int
language sql
immutable
as $$
  select case plan when 'starter' then 1 when 'growth' then 2 when 'plus' then 3 else 0 end;
$$;

-- People a plan allows, the owner included. Without a plan, just the owner.
create or replace function public.company_seat_limit(cid uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select case public.company_plan_of(cid)
    when 'starter' then 3 when 'growth' then 15 when 'plus' then 50 else 1 end;
$$;

-- Owner or admin: may see and decide the company's claims.
create or replace function public.is_company_admin(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_company_owner(cid) or exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = auth.uid() and m.status = 'active' and m.role = 'admin'
  );
$$;

-- ── Seat limit ───────────────────────────────────────────────────────────────

create or replace function public.check_company_seats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  used int;
begin
  if new.role = 'owner' or new.status not in ('invited', 'active') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status in ('invited', 'active') then
    return new;
  end if;
  select count(*) into used from public.company_members
    where company_id = new.company_id and status in ('invited', 'active') and id <> new.id;
  -- The owner's own row counts; a company made before Phase 4 may lack it.
  if not exists (select 1 from public.company_members where company_id = new.company_id and role = 'owner') then
    used := used + 1;
  end if;
  if used >= public.company_seat_limit(new.company_id) then
    raise exception 'team_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists company_members_check_seats on public.company_members;
create trigger company_members_check_seats
  before insert or update of status on public.company_members
  for each row execute function public.check_company_seats();

-- ── Team list for the owner (D1) ─────────────────────────────────────────────

create or replace function public.company_team(cid uuid)
returns table (
  id uuid, user_id uuid, email text, full_name text, role text, status text,
  shares_logbook boolean, invited_at timestamptz, joined_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.user_id, coalesce(u.email, m.invited_email), p.full_name, m.role, m.status,
         m.shares_logbook, m.invited_at, m.joined_at
  from public.company_members m
  left join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.company_id = cid
    and m.status in ('invited', 'active')
    and public.is_company_owner(cid)
  order by (m.role = 'owner') desc, (m.status = 'active') desc, m.invited_at;
$$;

-- ── Staff side: invites and membership (D3, D8) ──────────────────────────────

create or replace function public.my_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(email) from auth.users where id = auth.uid();
$$;

create or replace function public.my_company_invites()
returns table (id uuid, company_id uuid, company_name text, inviter_name text, role text, invited_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, c.id, c.name, p.full_name, m.role, m.invited_at
  from public.company_members m
  join public.companies c on c.id = m.company_id
  left join public.profiles p on p.id = c.owner_id
  where m.status = 'invited'
    and m.user_id is null
    and lower(m.invited_email) = public.my_email()
    and c.owner_id <> auth.uid()
  order by m.invited_at desc;
$$;

-- The company the person works for (staff or admin), if any. One at a time.
create or replace function public.my_company_membership()
returns table (
  member_id uuid, company_id uuid, company_name text, owner_name text, role text,
  shares_logbook boolean, plan text
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, c.id, c.name, p.full_name, m.role, m.shares_logbook, public.company_plan_of(c.id)
  from public.company_members m
  join public.companies c on c.id = m.company_id
  left join public.profiles p on p.id = c.owner_id
  where m.user_id = auth.uid() and m.status = 'active' and m.role <> 'owner'
  order by m.joined_at desc nulls last
  limit 1;
$$;

create or replace function public.accept_company_invite(mid uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.company_members%rowtype;
begin
  select * into inv from public.company_members where id = mid for update;
  if not found or inv.status <> 'invited' or inv.user_id is not null
     or lower(inv.invited_email) is distinct from public.my_email() then
    raise exception 'invite_not_found' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.company_members
    where user_id = auth.uid() and status = 'active' and role <> 'owner' and company_id <> inv.company_id
  ) then
    raise exception 'in_other_company' using errcode = 'P0001';
  end if;
  -- An earlier row for this person (left or declined) makes way for this one.
  delete from public.company_members
    where company_id = inv.company_id and user_id = auth.uid() and id <> mid;
  update public.company_members
    set user_id = auth.uid(), status = 'active', joined_at = now()
    where id = mid;
  return inv.company_id;
end;
$$;

create or replace function public.decline_company_invite(mid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.company_members set status = 'declined'
  where id = mid and status = 'invited' and user_id is null
    and lower(invited_email) = public.my_email();
$$;

-- Staff leave on their own; an owner can't leave their own company.
create or replace function public.leave_company(cid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.company_members set status = 'left', shares_logbook = false
  where company_id = cid and user_id = auth.uid() and role <> 'owner' and status = 'active';
$$;

create or replace function public.set_logbook_sharing(share boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.company_members set shares_logbook = share
  where user_id = auth.uid() and role <> 'owner' and status = 'active';
$$;

-- A team member's trip log, for the company owner, only while that person
-- shares it (D8). Trips only: never slips, pay or anything else.
create or replace function public.shared_trip_log(mid uuid)
returns table (
  id uuid, trip_date date, purpose text, distance_km numeric,
  start_address text, end_address text, odometer_start numeric, odometer_end numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.trip_date, t.purpose, t.distance_km, t.start_address, t.end_address,
         t.odometer_start, t.odometer_end
  from public.company_members m
  join public.mileage_trips t on t.user_id = m.user_id
  where m.id = mid and m.status = 'active' and m.shares_logbook
    and public.is_company_owner(m.company_id)
  order by t.trip_date desc, t.created_at desc;
$$;

-- ── Push notices ─────────────────────────────────────────────────────────────
-- Sent through Expo's push service to the token the app saves on the profile.
-- A failed send never blocks the claim.

create or replace function public.send_push(uid uuid, title text, body text, route text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  tok text;
begin
  select push_token into tok from public.profiles where id = uid;
  if tok is null or tok not like 'ExponentPushToken%' then
    return;
  end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := jsonb_build_object('to', tok, 'title', title, 'body', body, 'sound', 'default',
                               'data', jsonb_build_object('route', route)),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
exception when others then
  return;
end;
$$;

revoke all on function public.send_push(uuid, text, text, text) from public, anon, authenticated;

-- ── Claims (D4, D5, D6) ──────────────────────────────────────────────────────

create table if not exists public.claims (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('expense', 'trip')),
  expense_id uuid references public.expenses (id) on delete set null,
  trip_id uuid references public.mileage_trips (id) on delete set null,
  description text not null,
  category text,
  claim_date date not null,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 9999999.99),
  distance_km numeric,
  note text check (note is null or length(note) <= 500),
  storage_path text,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'rejected', 'paid')),
  reason text check (reason is null or length(reason) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  paid_at timestamptz,
  company_expense_id uuid references public.expenses (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists claims_company_idx on public.claims (company_id, status, created_at desc);
create index if not exists claims_user_idx on public.claims (user_id, created_at desc);
-- A slip or trip is claimed once, unless the claim was rejected.
create unique index if not exists claims_expense_once
  on public.claims (expense_id) where expense_id is not null and status <> 'rejected';
create unique index if not exists claims_trip_once
  on public.claims (trip_id) where trip_id is not null and status <> 'rejected';

alter table public.claims enable row level security;

-- Reads only. Claims are sent and decided through the functions below.
drop policy if exists "claims: own" on public.claims;
create policy "claims: own" on public.claims for select using (user_id = auth.uid());
drop policy if exists "claims: company admins" on public.claims;
create policy "claims: company admins" on public.claims for select using (public.is_company_admin(company_id));

-- Name of the person who sent a claim, for the company's inbox.
create or replace function public.claim_people(cid uuid)
returns table (user_id uuid, full_name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select distinct c.user_id, p.full_name, u.email
  from public.claims c
  left join public.profiles p on p.id = c.user_id
  left join auth.users u on u.id = c.user_id
  where c.company_id = cid and public.is_company_admin(cid);
$$;

-- D4: send a slip or a trip to the company. client_id makes a retry from the
-- phone's offline queue safe: the same id is never sent twice.
create or replace function public.send_claim(
  client_id uuid, expense uuid, trip uuid, trip_amount numeric, claim_note text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  mem record;
  e public.expenses%rowtype;
  t public.mileage_trips%rowtype;
  who text;
begin
  if exists (select 1 from public.claims where id = client_id and user_id = auth.uid()) then
    return client_id;
  end if;

  select m.company_id, c.owner_id, c.name into mem
  from public.company_members m join public.companies c on c.id = m.company_id
  where m.user_id = auth.uid() and m.status = 'active' and m.role <> 'owner'
  limit 1;
  if not found then
    raise exception 'not_in_company' using errcode = 'P0001';
  end if;
  if public.plan_rank(public.company_plan_of(mem.company_id)) < 2 then
    raise exception 'claims_need_growth' using errcode = 'P0001';
  end if;

  if (expense is null) = (trip is null) then
    raise exception 'one_record' using errcode = 'P0001';
  end if;

  if expense is not null then
    select * into e from public.expenses where id = expense and user_id = auth.uid() and company_id is null;
    if not found then
      raise exception 'record_not_found' using errcode = 'P0001';
    end if;
    insert into public.claims (id, company_id, user_id, kind, expense_id, description, category, claim_date,
                               amount, note, storage_path)
    values (client_id, mem.company_id, auth.uid(), 'expense', e.id,
            coalesce(nullif(trim(e.vendor), ''), e.category, 'Work cost'), e.category, e.expense_date,
            e.amount, nullif(trim(claim_note), ''), e.storage_path);
  else
    select * into t from public.mileage_trips where id = trip and user_id = auth.uid();
    if not found then
      raise exception 'record_not_found' using errcode = 'P0001';
    end if;
    if trip_amount is null or trip_amount <= 0 then
      raise exception 'amount_needed' using errcode = 'P0001';
    end if;
    insert into public.claims (id, company_id, user_id, kind, trip_id, description, category, claim_date,
                               amount, distance_km, note)
    values (client_id, mem.company_id, auth.uid(), 'trip', t.id,
            coalesce(nullif(trim(t.purpose), ''),
                     case when t.end_address is not null then 'Trip to ' || t.end_address end, 'Work trip'),
            'Travel & Transport', coalesce(t.trip_date, t.created_at::date),
            round(trip_amount, 2), t.distance_km, nullif(trim(claim_note), ''));
  end if;

  select coalesce(nullif(trim(full_name), ''), 'Someone') into who from public.profiles where id = auth.uid();
  perform public.send_push(mem.owner_id, 'New claim to pay back',
    who || ' sent you a claim.', '/claim-detail?id=' || client_id);
  return client_id;
end;
$$;

-- D6: approve, reject (with a reason) or mark as paid. Owner or admin only.
-- Paying a claim adds it to the company's expenses, so its tax and Reports
-- count it. No VAT is claimed on it: the slip isn't a tax invoice made out to
-- the company.
create or replace function public.decide_claim(cid uuid, action text, why text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  cl public.claims%rowtype;
  owner_uid uuid;
  nxt text;
  cat text;
  who text;
  paid_on date := (now() at time zone 'Africa/Johannesburg')::date;
  ty_start int;
  exp_id uuid;
begin
  select * into cl from public.claims where id = cid for update;
  if not found or not public.is_company_admin(cl.company_id) then
    raise exception 'claim_not_found' using errcode = 'P0001';
  end if;

  if action = 'approve' and cl.status = 'waiting' then
    nxt := 'approved';
  elsif action = 'reject' and cl.status = 'waiting' then
    if why is null or length(trim(why)) = 0 then
      raise exception 'reason_needed' using errcode = 'P0001';
    end if;
    nxt := 'rejected';
  elsif action = 'pay' and cl.status in ('waiting', 'approved') then
    nxt := 'paid';
  else
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if nxt = 'paid' then
    select owner_id into owner_uid from public.companies where id = cl.company_id;
    select coalesce(nullif(trim(full_name), ''), 'staff member') into who from public.profiles where id = cl.user_id;
    cat := case
      when cl.kind = 'trip' or cl.category = 'Vehicle Expenses' then 'Travel & Transport'
      when cl.category in ('Home Office', 'Medical', 'Retirement Annuity') or cl.category is null then 'Personal / Other'
      else cl.category
    end;
    ty_start := case when extract(month from paid_on) >= 3 then extract(year from paid_on)::int
                     else extract(year from paid_on)::int - 1 end;
    insert into public.expenses (user_id, company_id, vendor, amount, currency, category, tax_year, expense_date,
                                 is_deductible, vat_amount, notes)
    values (owner_uid, cl.company_id, cl.description, cl.amount, 'ZAR', cat,
            ty_start || '/' || right((ty_start + 1)::text, 2), paid_on,
            cat <> 'Personal / Other', 0,
            'Staff claim paid back to ' || who || coalesce('. ' || cl.note, ''))
    returning id into exp_id;
  end if;

  update public.claims set
    status = nxt,
    reason = case when nxt = 'rejected' then trim(why) else reason end,
    decided_by = case when nxt in ('approved', 'rejected') or decided_by is null then auth.uid() else decided_by end,
    decided_at = case when nxt in ('approved', 'rejected') or decided_at is null then now() else decided_at end,
    paid_at = case when nxt = 'paid' then now() else paid_at end,
    company_expense_id = coalesce(exp_id, company_expense_id)
  where id = cid;

  perform public.send_push(cl.user_id,
    case nxt when 'approved' then 'Claim approved' when 'rejected' then 'Claim rejected' else 'Claim paid' end,
    case nxt
      when 'approved' then 'Your claim for R ' || to_char(cl.amount, 'FM999G999G990') || ' was approved.'
      when 'rejected' then 'Your claim for R ' || to_char(cl.amount, 'FM999G999G990') || ' was rejected. See why in the app.'
      else 'Your claim for R ' || to_char(cl.amount, 'FM999G999G990') || ' was paid back.'
    end,
    '/claim-detail?id=' || cid);
  return nxt;
end;
$$;

-- The slip photo is shown to the company through the company-team edge
-- function (action "slip"), which checks is_company_admin and returns a
-- short-lived link. Storage policies are not changed.

-- ── Young staff incentive (D7, L6) ───────────────────────────────────────────
-- The owner's own payroll facts for each employee. Owner only, Growth or up.

create table if not exists public.eti_employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  member_id uuid references public.company_members (id) on delete set null,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  date_of_birth date not null,
  start_date date not null,
  end_date date,
  monthly_pay numeric(12, 2) not null check (monthly_pay >= 0 and monthly_pay <= 9999999.99),
  hours_a_month numeric(6, 2) not null default 160 check (hours_a_month > 0 and hours_a_month <= 744),
  has_valid_id boolean not null default true,
  is_connected_person boolean not null default false,
  paid_minimum_wage boolean not null default true,
  works_in_sez boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists eti_employees_company_idx on public.eti_employees (company_id);

alter table public.eti_employees enable row level security;

drop policy if exists "eti_employees: owner on growth" on public.eti_employees;
create policy "eti_employees: owner on growth" on public.eti_employees
  for all
  using (public.is_company_owner(company_id))
  with check (public.is_company_owner(company_id) and public.plan_rank(public.company_plan_of(company_id)) >= 2);

drop trigger if exists eti_employees_touch_updated_at on public.eti_employees;
create trigger eti_employees_touch_updated_at
  before update on public.eti_employees
  for each row execute function public.touch_companies_updated_at();

-- ── Grants ───────────────────────────────────────────────────────────────────

revoke all on function public.company_plan_of(uuid) from public, anon;
revoke all on function public.company_seat_limit(uuid) from public, anon;
revoke all on function public.is_company_admin(uuid) from public, anon;
revoke all on function public.company_team(uuid) from public, anon;
revoke all on function public.my_email() from public, anon;
revoke all on function public.my_company_invites() from public, anon;
revoke all on function public.my_company_membership() from public, anon;
revoke all on function public.accept_company_invite(uuid) from public, anon;
revoke all on function public.decline_company_invite(uuid) from public, anon;
revoke all on function public.leave_company(uuid) from public, anon;
revoke all on function public.set_logbook_sharing(boolean) from public, anon;
revoke all on function public.shared_trip_log(uuid) from public, anon;
revoke all on function public.claim_people(uuid) from public, anon;
revoke all on function public.send_claim(uuid, uuid, uuid, numeric, text) from public, anon;
revoke all on function public.decide_claim(uuid, text, text) from public, anon;

grant execute on function public.company_plan_of(uuid) to authenticated;
grant execute on function public.company_seat_limit(uuid) to authenticated;
grant execute on function public.is_company_admin(uuid) to authenticated;
grant execute on function public.company_team(uuid) to authenticated;
grant execute on function public.my_email() to authenticated;
grant execute on function public.my_company_invites() to authenticated;
grant execute on function public.my_company_membership() to authenticated;
grant execute on function public.accept_company_invite(uuid) to authenticated;
grant execute on function public.decline_company_invite(uuid) to authenticated;
grant execute on function public.leave_company(uuid) to authenticated;
grant execute on function public.set_logbook_sharing(boolean) to authenticated;
grant execute on function public.shared_trip_log(uuid) to authenticated;
grant execute on function public.claim_people(uuid) to authenticated;
grant execute on function public.send_claim(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.decide_claim(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
