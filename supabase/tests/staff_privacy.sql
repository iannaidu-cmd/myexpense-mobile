-- Staff privacy check (Phase 2 brief: staff cannot see other staff or
-- company figures). Safe on the live database: it builds a throwaway
-- company with an owner and two staff, then ends by raising an exception,
-- so every row it made is rolled back. Nothing is sent: no trigger on these
-- tables emails or pushes.
--
-- Run it in the SQL editor. It always "fails" with RESULT {...}. Pass means:
--   staff: every count is 0 except members = 1 (own row) and
--          my_membership_rpc = 1.
--   admin: as staff, plus claims_of_others = 1 and claim_people_rpc = 1
--          (approvers see claims; that is what the role is for).
-- Set o (an owner on Plus or a dev user, so the seat limit allows two staff)
-- and b (any other account) before running.
do $$
declare
  o uuid := '00000000-0000-0000-0000-000000000000'; -- owner
  b uuid := '00000000-0000-0000-0000-000000000000'; -- staff member under test
  c uuid; cid uuid := gen_random_uuid(); mc uuid := gen_random_uuid(); res jsonb := '{}'; r text;
begin
  select id into c from auth.users where id not in (o,b) order by created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub',o,'role','authenticated')::text, true);
  insert into companies(id, owner_id, name, assessed_loss) values (cid, o, 'RLS test co', 12345);
  insert into company_members(company_id, user_id, role, status) values (cid, o, 'owner', 'active');
  insert into company_members(company_id, user_id, role, status) values (cid, b, 'staff', 'active');
  insert into company_members(id, company_id, user_id, role, status, shares_logbook) values (mc, cid, c, 'staff', 'active', true);
  insert into claims(company_id, user_id, kind, description, claim_date, amount) values (cid, c, 'expense', 'other staff claim', current_date, 111);
  insert into expenses(user_id, company_id, vendor, amount, category) values (o, cid, 'co cost', 222, 'Other');
  insert into income(user_id, company_id, amount, source, tax_year) values (o, cid, 333, 'co sale', '2026/2027');
  insert into payroll_months(company_id, month, gross_pay, staff_count, paye, uif, sdl) values (cid, date '2026-12-01', 50000, 2, 5000, 500, 500);
  insert into payroll_people(company_id, full_name, id_number, tax_number) values (cid, 'x', '9001015800085', '0123456789');
  insert into company_balance_sheets(company_id, year_end, values) values (cid, date '2027-02-28', '{"cash": 1000}');
  insert into capital_disposals(user_id, company_id, kind, description, sold_on, proceeds, base_cost) values (o, cid, 'shares', 'x', current_date, 2000, 1000);
  insert into dividends(company_id, recipient_name, recipient_type, amount, paid_on, tax_amount, tax_due_on) values (cid, 'x', 'sa_person', 1000, current_date, 200, current_date);
  insert into owner_loans(company_id, person_name, direction) values (cid, 'x', 'company_lent');
  insert into assets(company_id, name, asset_class, method, cost, in_use_on) values (cid, 'x', 'other', 'full', 1000, current_date);
  insert into eti_employees(company_id, full_name, date_of_birth, start_date, monthly_pay) values (cid, 'x', date '2002-01-01', current_date, 5000);
  insert into provisional_payments(user_id, company_id, year_end_year, period, amount, paid_on) values (o, cid, 2027, 1, 999, current_date);

  foreach r in array array['staff','admin'] loop
    update company_members set role = r where company_id = cid and user_id = b;
    perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
    execute 'set local role authenticated';
    res := res || jsonb_build_object(r, jsonb_build_object(
      'companies', (select count(*) from companies where id = cid),
      'members', (select count(*) from company_members where company_id = cid),
      'claims_of_others', (select count(*) from claims where company_id = cid),
      'co_expenses', (select count(*) from expenses where company_id = cid),
      'co_income', (select count(*) from income where company_id = cid),
      'payroll', (select count(*) from payroll_months where company_id = cid),
      'payroll_people', (select count(*) from payroll_people where company_id = cid),
      'balance_sheet', (select count(*) from company_balance_sheets where company_id = cid),
      'capital_disposals', (select count(*) from capital_disposals where company_id = cid),
      'dividends', (select count(*) from dividends where company_id = cid),
      'owner_loans', (select count(*) from owner_loans where company_id = cid),
      'assets', (select count(*) from assets where company_id = cid),
      'eti', (select count(*) from eti_employees where company_id = cid),
      'provisional', (select count(*) from provisional_payments where company_id = cid),
      'team_rpc', (select count(*) from company_team(cid)),
      'claim_people_rpc', (select count(*) from claim_people(cid)),
      'other_staff_logbook_rpc', (select count(*) from shared_trip_log(mc)),
      'my_membership_rpc', (select count(*) from my_company_membership())));
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub',o,'role','authenticated')::text, true);
  end loop;
  raise exception 'RESULT %', res;
end $$;
