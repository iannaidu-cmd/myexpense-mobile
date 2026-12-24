-- Phase 2: Pro that comes with a company plan.
--
--   Growth  Pro for the owner.
--   Plus    Pro for the owner and every active member of the owner's companies.
--   Starter no Pro.
--
-- The company plan is bought by the owner, so it is recorded on the owner's
-- profile by the revenuecat-webhook (store products starting "company_"),
-- never by the app: companies.plan is written by the owner's phone and can't
-- be trusted to grant anything. Personal Pro (profiles.subscription) is not
-- touched by any of this.
--
-- Additive only: both columns start NULL, so nobody's access changes until a
-- company plan is bought.

alter table public.profiles
  add column if not exists company_plan text
    check (company_plan in ('starter', 'growth', 'plus')),
  add column if not exists company_plan_expires_at timestamptz;

-- Billing guard: same function as 20261202150000_annual_renewal_reminder.sql
-- plus the two company plan columns. Compare with the live definition
-- (pg_get_functiondef) before applying, in case it changed since.
create or replace function public.protect_billing_fields()
  returns trigger
  language plpgsql
as $$
begin
  if auth.role() = 'service_role' or auth.role() is null then
    return new;
  end if;

  if new.is_dev_user is distinct from old.is_dev_user then
    raise exception 'is_dev_user is read-only and cannot be changed by user sessions';
  end if;
  if new.subscription is distinct from old.subscription then
    raise exception 'subscription is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.subscription_expires_at is distinct from old.subscription_expires_at then
    raise exception 'subscription_expires_at is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.billing_issue_detected_at is distinct from old.billing_issue_detected_at then
    raise exception 'billing_issue_detected_at is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.refunded_at is distinct from old.refunded_at then
    raise exception 'refunded_at is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.subscription_store is distinct from old.subscription_store then
    raise exception 'subscription_store is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.subscription_will_renew is distinct from old.subscription_will_renew then
    raise exception 'subscription_will_renew is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.company_plan is distinct from old.company_plan then
    raise exception 'company_plan is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.company_plan_expires_at is distinct from old.company_plan_expires_at then
    raise exception 'company_plan_expires_at is managed by RevenueCat and cannot be changed directly';
  end if;
  if new.promo_expires_at is distinct from old.promo_expires_at then
    raise exception 'promo_expires_at is read-only and cannot be changed by user sessions';
  end if;
  if new.purged_at is distinct from old.purged_at then
    raise exception 'purged_at is set only by the account-deletion purge process';
  end if;

  return new;
end;
$$;

-- Does the signed-in person get Pro through a company plan? Answers only for
-- auth.uid(), and only true/false, so a member never sees the owner's billing.
-- security definer because members can't read the owner's profile.
-- A NULL expiry counts as running (the webhook writes NULL only for a
-- purchase without an end date).
create or replace function public.has_company_pro()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    -- Owner on Growth or Plus.
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.company_plan in ('growth', 'plus')
      and (p.company_plan_expires_at is null or p.company_plan_expires_at > now())
  ) or exists (
    -- Active member of a company whose owner is on Plus.
    select 1
    from public.company_members m
    join public.companies c on c.id = m.company_id
    join public.profiles o on o.id = c.owner_id
    where m.user_id = auth.uid()
      and m.status = 'active'
      and o.company_plan = 'plus'
      and (o.company_plan_expires_at is null or o.company_plan_expires_at > now())
  );
$$;

revoke all on function public.has_company_pro() from public, anon;
grant execute on function public.has_company_pro() to authenticated;

notify pgrst, 'reload schema';
