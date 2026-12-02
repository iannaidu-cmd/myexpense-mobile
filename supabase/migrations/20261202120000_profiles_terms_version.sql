-- Which version of the Terms of Service each user last accepted.
--
-- CURRENT_TERMS_VERSION in constants/terms.ts is the version the app shows.
-- A signed-in user whose terms_version is NULL or lower is sent to the
-- terms-accept screen until they accept, which writes terms_accepted_at
-- (now the time of the latest acceptance) and terms_version together.
--
-- Everyone who accepted before this column existed accepted version 1
-- (the 15 July 2026 terms). Users who never accepted stay NULL.
--
-- Users set this on their own row, the same trust level as
-- terms_accepted_at, so it is deliberately NOT in protect_billing_fields.
--
-- Must be applied BEFORE the app update that reads it ships: the profile
-- select names this column, and a missing column fails the whole select.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS terms_version integer DEFAULT NULL;

UPDATE public.profiles
  SET terms_version = 1
  WHERE terms_accepted_at IS NOT NULL
    AND terms_version IS NULL;

NOTIFY pgrst, 'reload schema';
