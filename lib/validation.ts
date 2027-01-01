// ─── Input Validation ─────────────────────────────────────────────────────────
// Central validation for all user-facing forms.
// Returns null on success, or an error string to show the user.
// ─────────────────────────────────────────────────────────────────────────────

import { CATEGORIES, COMPANY_ONLY_CATEGORIES, PERSONAL_BUSINESS_CATEGORIES, RENTAL_CATEGORY } from "@/constants/categories";

// SARS max realistic annual expense — hard ceiling
export const MAX_AMOUNT = 9_999_999.99;
export const MAX_AMOUNT_CENTS = 999_999_999; // for cents-based keypad

// Text field limits
export const MAX_VENDOR_LENGTH = 200;
export const MAX_NOTE_LENGTH = 500;
export const MAX_SOURCE_LENGTH = 200;

// ── Amount (decimal string, e.g. "1250.00") ───────────────────────────────────
export function validateAmount(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Amount is required.";

  const num = parseFloat(trimmed);
  if (isNaN(num)) return "Please enter a valid amount.";
  if (num <= 0) return "Amount must be greater than zero.";
  if (num > MAX_AMOUNT)
    return `Amount cannot exceed R ${MAX_AMOUNT.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}.`;

  // At most 2 decimal places
  const parts = trimmed.split(".");
  if (parts[1] && parts[1].length > 2)
    return "Amount can have at most 2 decimal places.";

  return null;
}

// ── Date (YYYY-MM-DD, no future dates for expenses) ───────────────────────────
export function validateDate(
  value: string,
  opts: { allowFuture?: boolean; fieldName?: string } = {},
): string | null {
  const { allowFuture = false, fieldName = "Date" } = opts;
  const trimmed = value.trim();
  if (!trimmed) return `${fieldName} is required.`;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed))
    return `${fieldName} must be in YYYY-MM-DD format.`;

  const parsed = new Date(trimmed);
  // new Date("2024-02-30") → Invalid Date or rolled-over date; detect both
  if (isNaN(parsed.getTime()))
    return `${fieldName} is not a valid date.`;

  // Verify the date didn't roll over (e.g. Feb 30 → Mar 1)
  const [year, month, day] = trimmed.split("-").map(Number);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  )
    return `${fieldName} is not a valid date.`;

  if (!allowFuture) {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (parsed > today) return `${fieldName} cannot be in the future.`;
  }

  return null;
}

// ── Non-negative amount (can legitimately be 0, unlike validateAmount which
// rejects <=0 for expense amounts — used for tax-liability inputs like
// other taxable income, medical aid contributions, tax already paid) ─────────
export function validateNonNegativeAmount(value: string, fieldName = "Amount"): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `${fieldName} is required.`;

  const num = parseFloat(trimmed);
  if (isNaN(num)) return `Please enter a valid ${fieldName.toLowerCase()}.`;
  if (num < 0) return `${fieldName} cannot be negative.`;
  if (num > MAX_AMOUNT)
    return `${fieldName} cannot exceed R ${MAX_AMOUNT.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}.`;

  const parts = trimmed.split(".");
  if (parts[1] && parts[1].length > 2)
    return `${fieldName} can have at most 2 decimal places.`;

  return null;
}

// ── Date of birth (YYYY-MM-DD, no future dates, plausible age range) ──────────
export function validateDateOfBirth(value: string): string | null {
  const dateError = validateDate(value, { allowFuture: false, fieldName: "Date of birth" });
  if (dateError) return dateError;

  const dob = new Date(value.trim());
  const ageInYears = (Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  if (ageInYears < 16) return "Date of birth implies an age under 16.";
  if (ageInYears > 120) return "Please check the date of birth.";

  return null;
}

// ── VAT registration number (SARS format: 10 digits, starts with 4) ───────────
export function validateVATNumber(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "VAT number is required.";
  if (!/^4\d{9}$/.test(trimmed))
    return "SARS VAT numbers are 10 digits starting with 4.";
  return null;
}

// ── Vehicle (mileage logbook) ─────────────────────────────────────────────────
export const MAX_VEHICLE_TEXT_LENGTH = 50;
export const MAX_ODOMETER_KM = 9_999_999;

export function validateVehicleText(value: string, fieldName: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `${fieldName} is required.`;
  if (trimmed.length > MAX_VEHICLE_TEXT_LENGTH)
    return `${fieldName} must be ${MAX_VEHICLE_TEXT_LENGTH} characters or fewer.`;
  return null;
}

export function validateVehicleYear(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Year is required.";
  if (!/^\d{4}$/.test(trimmed)) return "Year must be 4 digits, e.g. 2019.";
  const year = Number(trimmed);
  const maxYear = new Date().getFullYear() + 1; // next year's models go on sale early
  if (year < 1950 || year > maxYear) return `Year must be between 1950 and ${maxYear}.`;
  return null;
}

// SA plates vary by province and include personalised plates, so only a
// loose shape check: letters, digits, spaces and hyphens.
export function validateRegistration(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Registration number is required.";
  if (!/^[A-Za-z0-9 -]{2,12}$/.test(trimmed))
    return "Use letters, numbers, spaces or hyphens only (max 12).";
  return null;
}

// Optional field — empty is valid.
export function validateOdometer(value: string, fieldName = "Odometer reading"): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (isNaN(num) || num < 0) return `${fieldName} must be a positive number.`;
  if (num > MAX_ODOMETER_KM) return `${fieldName} looks too high.`;
  return null;
}

// Trip "From" / "To" place — SARS requires both for every business trip.
export const MAX_TRIP_PLACE_LENGTH = 200;
export function validateTripPlace(value: string, fieldName: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `Please add "${fieldName}". SARS needs it.`;
  if (trimmed.length > MAX_TRIP_PLACE_LENGTH)
    return `${fieldName} must be ${MAX_TRIP_PLACE_LENGTH} characters or fewer.`;
  return null;
}

// SARS requires the reason for every business trip.
export function validateTripReason(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Please say why you went. SARS needs it.";
  if (trimmed.length > MAX_NOTE_LENGTH)
    return `Reason must be ${MAX_NOTE_LENGTH} characters or fewer.`;
  return null;
}

// ── Vendor / text fields ──────────────────────────────────────────────────────
export function validateVendor(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Vendor / supplier is required.";
  if (trimmed.length > MAX_VENDOR_LENGTH)
    return `Vendor must be ${MAX_VENDOR_LENGTH} characters or fewer.`;
  return null;
}

export function validateNote(value: string): string | null {
  if (value.length > MAX_NOTE_LENGTH)
    return `Note must be ${MAX_NOTE_LENGTH} characters or fewer.`;
  return null;
}

export function validateSource(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Income source is required.";
  if (trimmed.length > MAX_SOURCE_LENGTH)
    return `Source must be ${MAX_SOURCE_LENGTH} characters or fewer.`;
  return null;
}

// ── Category (must be from the canonical SARS list) ───────────────────────────
// Derived from constants/categories.ts — the single source of truth — rather
// than a separately hand-maintained list. This used to drift (missing
// "Retirement Annuity" entirely, stale labels like "Telephone & Cell"
// instead of "Telephone & Internet"), which silently blocked logging an RA
// expense from the main Add Expense tab.
const VALID_EXPENSE_CATEGORIES = new Set([...[...CATEGORIES, ...COMPANY_ONLY_CATEGORIES, ...PERSONAL_BUSINESS_CATEGORIES].map((c) => c.label), RENTAL_CATEGORY]);

export function validateCategory(value: string): string | null {
  if (!value) return "Category is required.";
  if (!VALID_EXPENSE_CATEGORIES.has(value))
    return "Please select a valid ITR12 category.";
  return null;
}

const VALID_INCOME_SOURCES = new Set([
  "Income of Employment (Salary / Wage)",
  "Fees from Companies / CC for Services Rendered",
  "Commission",
  "Rental Income",
  "Other",
  "Consulting",
  "Cost of Goods Sold",
  "Delivery Expenses",
  "Interest Received",
  "Petrol Allowance",
  "Car Allowance",
  "Bonuses",
  "Overtime",
  "Fringe Benefits",
  "Income or Profits (Beneficiary of a Trust)",
  "Cell Phone Allowance",
  "Investment Income",
  "Income of Royalties",
  "Annuities",
  // Phase 2 (phase2_breaks): lib/investmentIncome.ts INVESTMENT_SOURCES.
  "Dividends from South African shares",
  "Dividends from overseas shares",
  "Interest from overseas",
]);

export function validateIncomeSource(value: string): string | null {
  if (!value) return "Income source is required.";
  if (!VALID_INCOME_SOURCES.has(value))
    return "Please select a valid income source.";
  return null;
}

// ── Convenience: collect all errors into one message ─────────────────────────
export function firstError(
  ...checks: Array<string | null>
): string | null {
  return checks.find((e) => e !== null) ?? null;
}
