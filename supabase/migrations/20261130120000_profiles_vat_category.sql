-- Which two-month VAT periods a registered vendor files for.
--
-- SARS Category A: periods end on odd months (Dec–Jan, Feb–Mar ... Oct–Nov).
-- SARS Category B: periods end on even months (Jan–Feb, Mar–Apr ... Nov–Dec).
--
-- The VAT summary uses this to show and export one return period at a time
-- (lib/vatPeriod.ts). NULL until the user picks; monthly (Category C) filers
-- use the "This month" view instead.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS vat_category text;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_vat_category_check'
  ) THEN
    ALTER TABLE profiles
      ADD CONSTRAINT profiles_vat_category_check
      CHECK (vat_category IS NULL OR vat_category IN ('A', 'B'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
