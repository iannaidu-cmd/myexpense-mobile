-- Phase 2, part 4 (D6): a slip the company has paid back no longer counts
-- towards the staff member's own tax.
--
-- When a claim for a personal slip is marked as paid, the staff member's own
-- copy of that expense is set to not deductible, with a note saying who paid
-- it back. Otherwise the same cost would lower both the company's tax (as a
-- company expense) and the staff member's.
--
-- Only touches the expense a paid claim points to, so only Phase 2 preview
-- testers' rows (claims can only be sent from Phase 2 builds). Additive:
-- a new version of decide_claim, nothing dropped.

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

    -- The staff member's own copy stops counting towards their tax.
    if cl.expense_id is not null then
      update public.expenses
        set is_deductible = false,
            notes = left(trim(both ' ' from coalesce(notes, '') || ' Paid back by '
                      || (select name from public.companies where id = cl.company_id) || '.'), 1000)
        where id = cl.expense_id and user_id = cl.user_id and company_id is null;
    end if;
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

notify pgrst, 'reload schema';
