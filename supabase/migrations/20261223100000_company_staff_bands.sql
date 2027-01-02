-- Staff bands match the company plans (C1 step 2, C9): just me, 2 to 3,
-- 4 to 15, 16 to 50. companies had no rows when this ran.
alter table public.companies drop constraint if exists companies_staff_band_check;
alter table public.companies add constraint companies_staff_band_check
  check (staff_band in ('just_me', '2_3', '4_15', '16_50'));
