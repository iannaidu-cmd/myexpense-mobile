-- Phase 2, part 4: the company's own rate for paying back work trips (D4).
--
-- The owner sets it once (Company details). A trip claim's amount is then
-- worked out here from the trip's km and that rate, so staff never type an
-- amount and the phone can't change it. The rate is the company's own choice,
-- not a SARS rate, and has no default: until it is set, trip claims can't be
-- sent. Each claim keeps the rate it was sent at.
--
-- Additive only: two new empty columns, a new function and a new version of
-- send_claim.
-- The trip_amount argument is kept so older preview builds still call it, but
-- it is no longer used.

alter table public.companies
  add column if not exists trip_rate_per_km numeric(8, 2)
    check (trip_rate_per_km is null or (trip_rate_per_km > 0 and trip_rate_per_km <= 1000));

alter table public.claims
  add column if not exists rate_per_km numeric(8, 2);

-- The rate of the company the person works for, so the claim sheet can show
-- the sum before sending. NULL when it isn't set or they aren't in a company.
create or replace function public.my_company_trip_rate()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select c.trip_rate_per_km
  from public.company_members m
  join public.companies c on c.id = m.company_id
  where m.user_id = auth.uid() and m.status = 'active' and m.role <> 'owner'
  order by m.joined_at desc nulls last
  limit 1;
$$;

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

  select m.company_id, c.owner_id, c.name, c.trip_rate_per_km into mem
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
    if mem.trip_rate_per_km is null then
      raise exception 'no_trip_rate' using errcode = 'P0001';
    end if;
    if coalesce(t.distance_km, 0) <= 0 then
      raise exception 'no_distance' using errcode = 'P0001';
    end if;
    insert into public.claims (id, company_id, user_id, kind, trip_id, description, category, claim_date,
                               amount, distance_km, rate_per_km, note)
    values (client_id, mem.company_id, auth.uid(), 'trip', t.id,
            coalesce(nullif(trim(t.purpose), ''),
                     case when t.end_address is not null then 'Trip to ' || t.end_address end, 'Work trip'),
            'Travel & Transport', coalesce(t.trip_date, t.created_at::date),
            round(t.distance_km * mem.trip_rate_per_km, 2), t.distance_km, mem.trip_rate_per_km,
            nullif(trim(claim_note), ''));
  end if;

  select coalesce(nullif(trim(full_name), ''), 'Someone') into who from public.profiles where id = auth.uid();
  perform public.send_push(mem.owner_id, 'New claim to pay back',
    who || ' sent you a claim.', '/claim-detail?id=' || client_id);
  return client_id;
end;
$$;

revoke all on function public.my_company_trip_rate() from public, anon;
revoke all on function public.send_claim(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.my_company_trip_rate() to authenticated;
grant execute on function public.send_claim(uuid, uuid, uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
