-- Staff privacy: a staff member or approver must not see the company's
-- figures. The member read policy exposed the whole companies row (assessed
-- loss, small business and turnover tax answers, tax and VAT numbers, plan).
-- The app never reads that row as a member: staff get the company name from
-- my_company_membership() and the trip rate from my_company_trip_rate(),
-- both of which return only those fields. Owners keep full access through
-- "companies: owner manages".
drop policy if exists "companies: members read" on public.companies;
