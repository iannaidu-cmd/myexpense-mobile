-- Phase 2: a company owner can also be a director and an employee of their
-- own company. profiles.paid_by_own_company: the owner is paid a salary by
-- the company (on its payroll, with an IRP5). Their own side ("Me", no
-- company open) then works like an employee's: IRP5s, PAYE, the travel
-- allowance and the employee tax pack. The company side is unchanged.
-- Null = not answered, read as no. Additive: the live app never reads it.
alter table public.profiles add column if not exists paid_by_own_company boolean;

comment on column public.profiles.paid_by_own_company is 'Phase 2: a company owner who is also paid a salary by their company, as a director or employee. Their own side then works like an employee''s (IRP5, PAYE). Null = not answered.';
