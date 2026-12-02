-- Annual plan expiry notice (Consumer Protection Act s14(2)(c), terms v2 s8).
-- supabase/functions/annual-renewal-reminder emails annual subscribers 40 to
-- 80 business days before their plan ends. This migration adds what it needs.

-- 1. What the revenuecat-webhook now records, so the notice can name the
--    right store and say whether the plan will renew. NULL = not known yet
--    (subscriptions bought before this; the notice then covers both cases).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS subscription_store text,
  ADD COLUMN IF NOT EXISTS subscription_will_renew boolean;

-- 2. Billing guard: both are set by the webhook only. Same function as live
--    on 2026-12-02 (checked with pg_get_functiondef) plus the two new checks.
CREATE OR REPLACE FUNCTION public.protect_billing_fields()
  RETURNS TRIGGER
  LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.role() = 'service_role' OR auth.role() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_dev_user IS DISTINCT FROM OLD.is_dev_user THEN
    RAISE EXCEPTION 'is_dev_user is read-only and cannot be changed by user sessions';
  END IF;
  IF NEW.subscription IS DISTINCT FROM OLD.subscription THEN
    RAISE EXCEPTION 'subscription is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at THEN
    RAISE EXCEPTION 'subscription_expires_at is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.billing_issue_detected_at IS DISTINCT FROM OLD.billing_issue_detected_at THEN
    RAISE EXCEPTION 'billing_issue_detected_at is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.refunded_at IS DISTINCT FROM OLD.refunded_at THEN
    RAISE EXCEPTION 'refunded_at is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.subscription_store IS DISTINCT FROM OLD.subscription_store THEN
    RAISE EXCEPTION 'subscription_store is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.subscription_will_renew IS DISTINCT FROM OLD.subscription_will_renew THEN
    RAISE EXCEPTION 'subscription_will_renew is managed by RevenueCat and cannot be changed directly';
  END IF;
  IF NEW.promo_expires_at IS DISTINCT FROM OLD.promo_expires_at THEN
    RAISE EXCEPTION 'promo_expires_at is read-only and cannot be changed by user sessions';
  END IF;
  IF NEW.purged_at IS DISTINCT FROM OLD.purged_at THEN
    RAISE EXCEPTION 'purged_at is set only by the account-deletion purge process';
  END IF;

  RETURN NEW;
END;
$$;

-- 3. One row per subscriber per plan period: proof the notice went out, and
--    what stops it being sent twice. Service role only (RLS on, no policies).
CREATE TABLE IF NOT EXISTS public.annual_renewal_notices (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id              uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period_end           date NOT NULL,
  business_days_before integer NOT NULL,
  sent_to              text,
  status               text NOT NULL CHECK (status IN ('sent', 'failed')),
  error                text,
  sent_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_end)
);
ALTER TABLE public.annual_renewal_notices ENABLE ROW LEVEL SECURITY;

-- 4. Daily at 07:00 UTC (09:00 in South Africa). The bearer secret lives in
--    the vault; the value below is a placeholder. On production it was set
--    to the same random value as `npx supabase secrets set
--    RENEWAL_REMINDER_SECRET=...` and never committed. Replace it before
--    replaying this migration anywhere else.
SELECT vault.create_secret('__SET_VIA_SUPABASE_SECRETS_SET__', 'renewal_reminder_secret')
WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'renewal_reminder_secret');

SELECT cron.schedule(
  'annual-renewal-reminder-daily',
  '0 7 * * *',
  $$
  SELECT net.http_post(
    url := 'https://hhfbbbxgmovfpaziebsw.supabase.co/functions/v1/annual-renewal-reminder',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'renewal_reminder_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
  $$
)
WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'annual-renewal-reminder-daily');

NOTIFY pgrst, 'reload schema';
