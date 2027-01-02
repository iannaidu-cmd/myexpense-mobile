// ─── Database Types ───────────────────────────────────────────────────────────
// TypeScript interfaces matching every Supabase table.
// Import these instead of using 'any' for all database operations.
// ─────────────────────────────────────────────────────────────────────────────

export interface Profile {
  id: string;
  full_name: string | null;
  business_name: string | null;
  phone: string | null;
  tax_number: string | null;
  work_type: string | null;
  /** How they earn (lib/roles.ts). NULL = never picked; derived from work_type. */
  earning_type: "self_employed" | "employee" | "employer" | null;
  /** Phase 2 travel check (lib/travelCheck.ts). NULL until answered. */
  travel_allowance_type?: "fixed" | "reimbursive" | "km_only" | "none" | null;
  commission_over_half?: boolean | null;
  has_company_car?: boolean | null;
  /** Tax year the travel check was answered for; asked again each year. */
  travel_check_tax_year?: string | null;
  has_side_income?: boolean | null;
  /** Phase 2 (F2): answers to the personal turnover tax check (lib/turnoverPersonal.ts). */
  turnover_tax_answers?: Record<string, boolean | null> | null;
  /** Phase 2 (F3): "YYYY-MM-DD" the person registered for turnover tax; null = not registered. */
  turnover_tax_registered_on?: string | null;
  /** Phase 2 (F2): "YYYY-MM-DD" the business started trading. */
  turnover_business_started_on?: string | null;
  /** Phase 2 (F2): "YYYY-MM-DD" the turnover tax application was sent to SARS. */
  turnover_tax_applied_on?: string | null;
  /** "YYYY-MM-DD" — drives age-based rebate selection in lib/taxLiability.ts. */
  date_of_birth: string | null;
  medical_aid_monthly: number | null;
  medical_aid_dependants: number;
  has_disability: boolean;
  vat_registered: boolean;
  /** SARS VAT registration number — 10 digits, only meaningful when vat_registered is true. */
  vat_number: string | null;
  /** SARS two-monthly VAT period category: A ends on odd months, B on even. NULL until chosen. */
  vat_category: "A" | "B" | null;
  active_tax_year: string;
  subscription: "free" | "pro" | "business";
  is_dev_user: boolean;
  push_token: string | null;
  terms_accepted_at: string | null;
  terms_version: number | null;
  /** Manually-granted comp access (e.g. "3 months free") — active while in the future. */
  promo_expires_at: string | null;
  /** Current RevenueCat entitlement expiry, synced by supabase/functions/revenuecat-webhook. */
  subscription_expires_at: string | null;
  /** Set when a renewal payment fails; cleared on the next successful renewal. Drives the 7-day access grace period. */
  billing_issue_detected_at: string | null;
  /** Set when RevenueCat reports a refund; Pro stays on until subscription_expires_at (refund + 7 days), then the expire-refunded-pro cron job ends it. */
  refunded_at: string | null;
  /** Set when the user requests account deletion; cleared if they cancel. supabase/functions/purge-deleted-accounts strips PII and revokes login 30 days after this is set. */
  deletion_requested_at: string | null;
  /** Set by purge-deleted-accounts once the 30-day purge has run — this row is now a PII-stripped tombstone kept alive only so retained expenses/income (which CASCADE from profiles.id) aren't lost. Anchors the eventual 5-year final-purge. */
  purged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  user_id: string;
  vendor: string;
  amount: number;
  currency: string;
  category: string;
  itr12_code: string | null;
  tax_year: string;
  expense_date: string;
  is_deductible: boolean;
  vat_amount: number | null;
  notes: string | null;
  receipt_url: string | null;
  storage_path: string | null;
  ocr_raw: Record<string, unknown> | null;
  /** Set only on the system-managed s11(e) wear-and-tear row for this vehicle
   *  and tax year (services/wearAndTearService.ts). Not user-editable. */
  wear_and_tear_vehicle_id?: string | null;
  /** Full amount before the business-use % was applied (amount = gross × pct).
   *  Null on rows saved before 29 Sep 2026 or with no apportionment. */
  gross_amount?: number | null;
  /** The business-use % (0–100) applied when saved. */
  business_use_pct?: number | null;
  /** The vehicle a Vehicle Expenses cost was for. */
  vehicle_id?: string | null;
  /** ITR12 field picked for categories that span several fields (Professional
   *  Fees, Home Office); see SARS_FIELD_TYPES in lib/itr12Summary.ts. */
  sars_field?: string | null;
  /** Phase 2 (F12): the income entry a "Bad debts" expense writes off. */
  bad_debt_income_id?: string | null;
  /** Phase 2 (extra 2): the rental property a "Rental property" cost is for. */
  rental_property_id?: string | null;
  /** The sole proprietor's payroll month that made this Staff costs expense. */
  payroll_month_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Receipt {
  id: string;
  user_id: string;
  expense_id: string | null;
  storage_path: string;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  ocr_status: "pending" | "processing" | "done" | "failed";
  ocr_result: Record<string, unknown> | null;
  created_at: string;
}

export interface TaxSummary {
  id: string;
  user_id: string;
  tax_year: string;
  total_expenses: number;
  total_deductions: number;
  est_tax_saving: number;
  deduction_rate: number;
  itr12_readiness_pct: number;
  category_breakdown: Record<string, number> | null;
  last_calculated_at: string;
}

// SARS tax liability estimate (owed/refund) for a tax year — see
// lib/taxLiability.ts for the calculation engine and
// services/taxLiabilityService.ts for the Supabase read/write layer.
export interface TaxLiabilityEstimate {
  id: string;
  user_id: string;
  tax_year: string;
  other_taxable_income: number;
  retirement_annuity_contributions: number;
  tax_already_paid: number;
  donations_ytd: number | null;
  /** Phase 2 (F12): assessed loss carried forward on last year's ITA34.
   *  NULL when not entered. */
  assessed_loss_brought_forward?: number | null;
  /** Phase 2 extra: the part of other_taxable_income that is interest earned
   *  in South Africa (for the interest exemption). NULL when not entered. */
  other_interest?: number | null;
  /** Phase 2 (F12): SARS ring-fenced that loss (s20A). NULL = not answered. */
  assessed_loss_ring_fenced?: boolean | null;
  /** Phase 2 (F12): cost of stock still on hand on the last day of the tax
   *  year. Next year's opening stock. NULL when not entered. */
  closing_stock?: number | null;
  /** Phase 2 working abroad (B7b), NULL until answered. */
  days_abroad?: number | null;
  longest_stretch_abroad?: number | null;
  foreign_employment_income?: number | null;
  retirement_severance_lump_sum: number;
  prior_retirement_severance_lump_sums: number;
  /** Real tax from an issued SARS directive for retirement_severance_lump_sum, if known — overrides the estimate. */
  actual_lump_sum_tax: number | null;
  /** Additional lump sums in the same tax year beyond the primary one above — see lib/taxLiability.ts LumpSumEntry. */
  additional_lump_sums: { grossAmount: number; actualTax?: number | null }[];
  taxable_income: number;
  gross_tax: number;
  rebates_applied: number;
  medical_credit_applied: number;
  lump_sum_tax: number;
  final_liability: number; // positive = owing, negative = refund
  last_calculated_at: string;
  created_at: string;
  updated_at: string;
}

export interface NewTaxLiabilityEstimate {
  tax_year: string;
  other_taxable_income: number;
  retirement_annuity_contributions: number;
  tax_already_paid: number;
  donations_ytd?: number | null;
  /** Phase 2 (F12). Undefined = not sent, so the saved value is kept. */
  assessed_loss_brought_forward?: number | null;
  assessed_loss_ring_fenced?: boolean | null;
  closing_stock?: number | null;
  other_interest?: number | null;
  retirement_severance_lump_sum: number;
  prior_retirement_severance_lump_sums: number;
  actual_lump_sum_tax?: number | null;
  additional_lump_sums?: { grossAmount: number; actualTax?: number | null }[];
}

export interface AppReleaseInfo {
  platform: "ios" | "android";
  latest_build: number;
  latest_version: string;
  store_url: string;
  updated_at: string;
}

// ─── Form / input types ───────────────────────────────────────────────────────

export interface NewExpense {
  vendor: string;
  amount: number;
  category: string;
  itr12_code?: string | null;
  tax_year: string;
  expense_date: string;
  is_deductible?: boolean;
  vat_amount?: number;
  notes?: string;
  receipt_url?: string;
  storage_path?: string;
  gross_amount?: number | null;
  business_use_pct?: number | null;
  vehicle_id?: string | null;
  sars_field?: string | null;
  /** Only sent for a bad debt (app/bad-debt.tsx). */
  bad_debt_income_id?: string | null;
  /** Only sent for a rental cost (services/rentalService.ts). */
  rental_property_id?: string | null;
}

export interface UpdateExpense extends Partial<NewExpense> {
  id: string;
}

// ─── ITR12 Categories (SARS-aligned) ─────────────────────────────────────────
// field: the exact label used in the eFiling Local Business Income section (Pg 11-12).
// code:  only set where SARS assigns a standalone source code outside that section.
// For sole proprietors all expenditure goes into the Local Business schedule;
// individual line items are named fields, not coded. Only the net taxable
// profit/loss carries a code (4222/4223, calculated by SARS).
//
// Keys must exactly match constants/categories.ts CATEGORIES labels — this
// table used to carry its own shorter, drifted set of keys (missing Rent,
// Repairs & Maintenance, Vehicle Expenses, Training & Education, Interest &
// Finance Charges, and a "Non-deductible"/"Entertainment"/"Other Deductible"
// set that never matched any real category name), which meant CSV/PDF export
// silently fell back to a generic "Other" field for any expense in those
// categories instead of the correct SARS line.

export const ITR12_CATEGORIES: Record<
  string,
  { field: string; code: string; section: string }
> = {
  "Travel & Transport":         { field: "Travel Costs – Local",           code: "",     section: "S11(a) – Pg 11-12" },
  "Home Office":                { field: "Rental Paid",                    code: "",     section: "S11(a) – Pg 11-12" },
  "Equipment & Tools":          { field: "Depreciation",                   code: "",     section: "S11(e) – Pg 11-12" },
  "Software & Subscriptions":   { field: "Other",                          code: "",     section: "S11(a) – Pg 11-12" },
  "Meals & Entertainment":      { field: "Entertainment",                  code: "",     section: "S11(a) – Pg 11-12" },
  "Professional Fees":          { field: "Consulting Fees Paid",           code: "",     section: "S11(a) – Pg 11-12" },
  Utilities:                    { field: "Electricity / Rates and Taxes",  code: "",     section: "S11(a) – Pg 11-12" },
  "Marketing & Advertising":    { field: "Other",                          code: "",     section: "S11(a) – Pg 11-12" },
  "Bank Charges":               { field: "Bank Charges",                   code: "",     section: "S11(a) – Pg 11-12" },
  "Interest & Finance Charges": { field: "Interest / Finance Charges",     code: "",     section: "S11(a) – Pg 11-12" },
  Insurance:                    { field: "Insurance",                      code: "",     section: "S11(a) – Pg 11-12" },
  Rent:                         { field: "Rental Paid",                    code: "",     section: "S11(a) – Pg 11-12" },
  "Repairs & Maintenance":      { field: "Repairs / Maintenance",          code: "",     section: "S11(a) – Pg 11-12" },
  "Training & Education":       { field: "Other",                          code: "",     section: "S11(a) – Pg 11-12" },
  "Telephone & Internet":       { field: "Telephone",                      code: "",     section: "S11(a) – Pg 11-12" },
  "Vehicle Expenses":           { field: "Travel Costs – Local",           code: "",     section: "S11(a) – Pg 11-12" },
  // Medical tax credits, not business expenditure (lib/itr12Summary.ts MEDICAL_TYPES).
  Medical:                      { field: "Medical section",                code: "4005/4020/4034", section: "Medical credits – S6A/S6B" },
  "Retirement Annuity":         { field: "Total contributions",            code: "4006", section: "RA – Pg 23" },
  "Personal / Other":           { field: "Not Deductible",                 code: "",     section: "" },
  // Phase 2 (F12). Stock and materials goes in Cost of Sales, above the
  // expenditure fields (lib/itr12Summary.ts buildExpenditure).
  "Staff costs":                { field: "Salaries and Wages",             code: "",     section: "S11(a) – Pg 11-12" },
  "Stock and materials":        { field: "Cost of Sales",                  code: "",     section: "S11(a)/S22 – Pg 11-12" },
  "Bad debts":                  { field: "Bad Debts",                      code: "",     section: "S11(i) – Pg 11-12" },
};

export const CATEGORY_LIST = Object.keys(ITR12_CATEGORIES);

// ─── Tax years ────────────────────────────────────────────────────────────────
// ACTIVE_TAX_YEAR is derived from today's date (not hand-set) so it rolls over
// automatically every 1 March — see lib/taxRules.ts getCurrentTaxYear().

import { getCurrentTaxYear } from "@/lib/taxRules";

export const ACTIVE_TAX_YEAR = getCurrentTaxYear();

function recentTaxYears(count = 6): string[] {
  const startYear = parseInt(ACTIVE_TAX_YEAR.split("/")[0], 10);
  return Array.from({ length: count }, (_, i) => {
    const y = startYear - i;
    return `${y}/${String(y + 1).slice(-2)}`;
  });
}

export const TAX_YEARS = recentTaxYears();
