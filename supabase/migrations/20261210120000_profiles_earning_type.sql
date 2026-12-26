-- Phase 2 (A0/A2/A4): the three-way choice of how someone earns.
--
--   earning_type  'self_employed' | 'employee' | 'employer', NULL until chosen.
--
-- work_type stays as it is and keeps meaning what it means today (sole,
-- freelancer, contractor, employed, other). It is the "legacy role" the brief
-- asks to keep: the vehicle rules, ITR12 export and logbook still read it.
--
-- Additive only, so nothing live users rely on changes:
--   * no backfill. A NULL earning_type is read by the app as
--     'employee' when work_type = 'employed', otherwise 'self_employed'
--     (lib/roles.ts earningTypeOf), which is how the app treats them today.
--   * the trigger keeps the two in step when an older build (which only knows
--     work_type) changes someone's work type on My profile. It only touches the
--     row being updated, never other rows. An employer's earning_type is left
--     alone, since their work_type describes them personally.

alter table public.profiles
  add column if not exists earning_type text
  check (earning_type in ('self_employed', 'employee', 'employer'));

comment on column public.profiles.earning_type is
  'How the person earns: self_employed, employee or employer. NULL = not chosen yet; the app derives it from work_type.';

create or replace function public.sync_earning_type_from_work_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.work_type is distinct from old.work_type
     and new.earning_type is not distinct from old.earning_type
     and new.work_type is not null
     and coalesce(new.earning_type, '') <> 'employer'
     and new.earning_type is not null then
    new.earning_type := case when new.work_type = 'employed' then 'employee' else 'self_employed' end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_earning_type on public.profiles;
create trigger trg_sync_earning_type
  before update on public.profiles
  for each row execute function public.sync_earning_type_from_work_type();
