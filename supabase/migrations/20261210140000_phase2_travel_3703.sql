-- Phase 2 (B1): the travel check's first question has four answers, not three.
-- "My employer only pays back my kilometres, with no tax" is code 3703 on the
-- IRP5. It is saved as 'km_only' on the profile and can be captured on an IRP5.
--
-- Additive: only widens two checks on columns nothing live reads yet.

alter table public.profiles
  drop constraint if exists profiles_travel_allowance_type_check;
alter table public.profiles
  add constraint profiles_travel_allowance_type_check
  check (travel_allowance_type in ('fixed', 'reimbursive', 'km_only', 'none'));

alter table public.irp5_certificates
  drop constraint if exists irp5_certificates_travel_allowance_code_check;
alter table public.irp5_certificates
  add constraint irp5_certificates_travel_allowance_code_check
  check (travel_allowance_code in ('3701', '3702', '3703'));
