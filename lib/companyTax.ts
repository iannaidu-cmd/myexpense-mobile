// ─── Company tax (Phase 2, part 3: C2 hero, C3 check) ────────────────────────
// The company tax estimate on company Home, and the small business
// corporation (SBC) check.
//
// SBC (Income Tax Act s12E): all owners are natural persons, no owner holds
// shares in another company (allowed exceptions aside), gross income is
// R20 million or less, and investment plus personal service income is 20% or
// less of it. A company that qualifies pays tax on the SBC table
// (lib/taxRules.ts SBC_BRACKETS) for years ending 1 April 2026 to 31 March
// 2027, the only years that table is confirmed for; otherwise the standard
// company rate.
//
// The three ownership answers are the owner's (C1 step 3, C3). The R20
// million test is answered from the company's own income records, never asked.
// ─────────────────────────────────────────────────────────────────────────────

import {
  computeGrossTax,
  sbcBracketsFor,
  SBC_BRACKETS_YEAR_ENDS,
  SBC_TURNOVER_LIMIT,
  TURNOVER_TAX_BRACKETS,
  TURNOVER_TAX_LIMIT,
} from "@/lib/taxRules";

/** Standard company income tax rate, years of assessment ending on or after
 *  31 March 2023. Source: SARS, Rates of tax for companies. Checked 10 Dec 2026. */
export const COMPANY_TAX_RATE = 0.27;

export const COMPANY_TAX_SOURCE = "SARS, Companies: rates of tax and small business corporations (s12E)";
export const COMPANY_TAX_CHECKED = "10 Dec 2026";

export type SbcAnswers = {
  owners_all_people: boolean | null;
  owners_hold_other_shares: boolean | null;
  investment_or_personal_services_over_20pct: boolean | null;
};

export type SbcResult =
  | { status: "may_qualify" }
  | { status: "does_not_qualify"; reason: string }
  | { status: "not_answered" };

/** The SBC result from the owner's answers and the year's company income
 *  (excluding VAT). Unanswered questions give "not_answered" unless an
 *  answered one already rules it out. */
export function sbcResult(a: SbcAnswers, yearIncome: number): SbcResult {
  if (a.owners_all_people === false)
    return { status: "does_not_qualify", reason: "Every owner has to be a person, not another company or a trust." };
  if (a.owners_hold_other_shares === true)
    return { status: "does_not_qualify", reason: "Owners can't hold shares in another company, apart from a few listed exceptions." };
  if (a.investment_or_personal_services_over_20pct === true)
    return {
      status: "does_not_qualify",
      reason: "No more than 20% of the income can come from investments or from personal services.",
    };
  if (yearIncome > SBC_TURNOVER_LIMIT)
    return { status: "does_not_qualify", reason: "The company's income this year is over R20 million." };
  if (
    a.owners_all_people == null ||
    a.owners_hold_other_shares == null ||
    a.investment_or_personal_services_over_20pct == null
  )
    return { status: "not_answered" };
  return { status: "may_qualify" };
}

/** Whether the SBC table is used: the company may qualify and the app has a
 *  confirmed table for the year it ends on (lib/taxRules.ts sbcBracketsFor). */
export function usesSbcTable(sbc: SbcResult, yearEndIso: string): boolean {
  return sbc.status === "may_qualify" && sbcBracketsFor(yearEndIso) != null;
}

/** Estimated company income tax for the year on taxable income (income less
 *  deductible expenses, both excluding VAT). SBC table only when it may
 *  qualify and the year ends in the table’s range; otherwise (including
 *  unanswered) the standard rate. */
export function companyTaxEstimate(taxableIncome: number, sbc: SbcResult, yearEndIso: string): number {
  if (taxableIncome <= 0) return 0;
  const brackets = sbc.status === "may_qualify" ? sbcBracketsFor(yearEndIso) : null;
  if (brackets) return computeGrossTax(taxableIncome, brackets);
  return Math.round(taxableIncome * COMPANY_TAX_RATE);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-04-01" → "1 April 2026" */
const longDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

/** One line under the estimate saying which basis it used. */
export function companyTaxBasis(sbc: SbcResult, yearEndIso: string): string {
  if (usesSbcTable(sbc, yearEndIso)) return "Estimate on the small business rates, from your income and expenses";
  if (sbc.status === "may_qualify")
    return `Estimate at 27%. The small business rates in MyExpense are for company years ending ${longDay(SBC_BRACKETS_YEAR_ENDS.from)} to ${longDay(SBC_BRACKETS_YEAR_ENDS.to)}. SARS hasn't announced the rates for later years yet`;
  return "Estimate at 27%, from your income and expenses";
}

// ── Company registration number (C1 step 1) ──────────────────────────────────
// CIPC numbers look like 2019/123456/07: year, six digits, two-digit type.
export function isCompanyRegNumber(v: string): boolean {
  return /^(19|20)\d{2}\/\d{6}\/\d{2}$/.test(v.trim());
}

/** Formats a CIPC number as it is typed: the person types digits only and
 *  the slashes appear (2026/140774/07). A slash shows only once a digit
 *  follows it, so backspace never gets stuck on one. */
export function formatCompanyRegNumber(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 12);
  if (d.length <= 4) return d;
  if (d.length <= 10) return `${d.slice(0, 4)}/${d.slice(4)}`;
  return `${d.slice(0, 4)}/${d.slice(4, 10)}/${d.slice(10)}`;
}

/** Digits only, at most `max` of them: SARS tax and VAT numbers as typed. */
export function digitsOnly(v: string, max = 10): string {
  return v.replace(/\D/g, "").slice(0, max);
}

/** SARS income tax reference numbers are 10 digits; companies start with 9. */
export function isCompanyTaxNumber(v: string): boolean {
  return /^9\d{9}$/.test(v.replace(/\s/g, ""));
}

/** VAT numbers are 10 digits starting with 4. */
export function isVatNumber(v: string): boolean {
  return /^4\d{9}$/.test(v.replace(/\s/g, ""));
}

/** Turnover tax on a year's taxable turnover (excluding VAT), on SARS's
 *  table in lib/taxRules.ts. Null when turnover is over the R2.3 million
 *  qualifying limit, where turnover tax isn't open to the business. For the
 *  C4 turnover tax check and the estimate for a registered company. */
export function turnoverTaxEstimate(turnover: number): number | null {
  const t = Math.max(turnover, 0);
  if (t > TURNOVER_TAX_LIMIT) return null;
  return computeGrossTax(t, TURNOVER_TAX_BRACKETS);
}
