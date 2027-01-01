// Phase 2, extra 3: loans between a company and its owners (company
// workspace, behind phase2_breaks). Pure functions, shared by the screens,
// the ITR14 worksheet and the tests.
//
// - The company lent to an owner: an asset of the company. When the owner
//   pays less interest than SARS's official rate, the interest they do not
//   pay is taxed:
//     * the loan is because of their shares, and they live in South Africa:
//       a deemed dividend (Income Tax Act s64E(4)), treated as paid on the
//       last day of the company's year. The company pays 20% dividends tax
//       on it, with the DTR01, by the end of the next month;
//     * the loan is because of their job (they are on the payroll): a
//       fringe benefit (Seventh Schedule para 2(f) and 11), added to their
//       taxable pay each month so PAYE is worked out on it.
// - An owner lent to the company: a liability. No tax on the company.
//
// Both show on the ITR14 balance sheet under the form's own loan fields.
import { DIVIDENDS_TAX_RATE } from "@/lib/companyFigures";
import type { Itr14Form } from "@/lib/itr14";

/** SARS Table 3, "Rates at which interest-free or low interest loans are
 *  subject to income tax", October 2026 issue. The official rate is the repo
 *  rate plus 1%, from the first day of the month after a repo change. */
export const OFFICIAL_RATE_SOURCE = "SARS Interest Rates Table 3 (October 2026)";
export const OFFICIAL_RATE_CHECKED = "1 Jan 2027";
export const OFFICIAL_RATE_URL = "https://www.sars.gov.za/wp-content/uploads/Legal/Rates/Legal-Pub-IRT-03-Interest-Rates-Table-3.pdf";
export const OFFICIAL_RATES: { from: string; rate: number }[] = [
  { from: "2024-12-01", rate: 8.75 },
  { from: "2025-02-01", rate: 8.5 },
  { from: "2025-06-01", rate: 8.25 },
  { from: "2025-09-01", rate: 8.0 },
  { from: "2025-12-01", rate: 7.75 },
  { from: "2026-06-01", rate: 8.0 },
  { from: "2026-10-01", rate: 8.25 },
];
/** The newest date the table covers for sure; later days use the last rate
 *  until SARS publishes a new one (the screens say so). */
export const OFFICIAL_RATE_LATEST_FROM = OFFICIAL_RATES[OFFICIAL_RATES.length - 1].from;

/** Seventh Schedule para 11(4)(a): a casual loan to an employee of R3,000 or
 *  less is not a fringe benefit. Applied day by day on what is owed. */
export const SMALL_EMPLOYEE_LOAN = 3000;
export const SMALL_EMPLOYEE_LOAN_SOURCE = "Income Tax Act, Seventh Schedule, paragraph 11(4)(a)";

export type LoanDirection = "company_lent" | "owner_lent";
export type LoanReason = "shares" | "employment";

export interface OwnerLoan {
  id: string;
  person_name: string;
  direction: LoanDirection;
  reason: LoanReason | null;
  resident: boolean;
  /** Yearly % the loan charges; 0 = interest-free. */
  interest_rate: number;
}

export interface LoanEntry {
  id?: string;
  loan_id?: string;
  /** "YYYY-MM-DD" */
  on_date: string;
  /** Lent (positive) or paid back (negative). */
  amount: number;
}

/** The official rate on a day, or null before the table starts. */
export function officialRateOn(isoDay: string): number | null {
  let rate: number | null = null;
  for (const r of OFFICIAL_RATES) if (isoDay >= r.from) rate = r.rate;
  return rate;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** What is owed at the end of a day. */
export function balanceOn(entries: LoanEntry[], isoDay: string): number {
  return round2(entries.filter((e) => e.on_date <= isoDay).reduce((s, e) => s + Number(e.amount), 0));
}

export type LoanTax = "deemed_dividend" | "fringe_benefit" | "none";

/** Which tax the interest not paid falls under. */
export function loanTaxKind(loan: Pick<OwnerLoan, "direction" | "reason" | "resident">): LoanTax {
  if (loan.direction !== "company_lent") return "none";
  if (loan.reason === "employment") return "fringe_benefit";
  if (loan.reason === "shares" && loan.resident) return "deemed_dividend";
  return "none";
}

export interface LoanMonth {
  /** "YYYY-MM" */
  month: string;
  official: number;
  charged: number;
  /** Interest not paid, the taxable amount for the month. */
  forgone: number;
}

export interface LoanYear {
  opening: number;
  closing: number;
  lent: number;
  repaid: number;
  /** Interest at the official rate on what was owed each day. */
  officialInterest: number;
  /** Interest at the loan's own rate. */
  chargedInterest: number;
  /** The difference, never below 0: the deemed dividend or fringe benefit. */
  forgone: number;
  tax: LoanTax;
  /** 20% dividends tax, only for a deemed dividend. */
  dividendsTax: number;
  months: LoanMonth[];
  /** Some days were after the newest rate in the table. */
  usesLatestRate: boolean;
}

/**
 * A loan over one year (start and end are "YYYY-MM-DD", both included).
 * Interest is worked out day by day on what was owed at the end of each
 * day, at rate / 365, as SARS's official rate is a yearly rate.
 */
export function loanYear(loan: OwnerLoan, entries: LoanEntry[], startIso: string, endIso: string): LoanYear {
  const sorted = [...entries].sort((a, b) => a.on_date.localeCompare(b.on_date));
  const opening = balanceOn(sorted, dayBefore(startIso));
  const inYear = sorted.filter((e) => e.on_date >= startIso && e.on_date <= endIso);
  const lent = round2(inYear.filter((e) => e.amount > 0).reduce((s, e) => s + Number(e.amount), 0));
  const repaid = round2(-inYear.filter((e) => e.amount < 0).reduce((s, e) => s + Number(e.amount), 0));
  const tax = loanTaxKind(loan);

  const monthMap = new Map<string, LoanMonth>();
  let official = 0;
  let charged = 0;
  let usesLatestRate = false;
  let bal = opening;
  let i = 0;
  const day = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  while (day <= end) {
    const d = isoOf(day);
    while (i < inYear.length && inYear[i].on_date === d) bal = round2(bal + Number(inYear[i++].amount));
    const smallStaffLoan = tax === "fringe_benefit" && bal <= SMALL_EMPLOYEE_LOAN;
    if (loan.direction === "company_lent" && bal > 0 && !smallStaffLoan) {
      const rate = officialRateOn(d) ?? 0;
      if (d >= OFFICIAL_RATE_LATEST_FROM) usesLatestRate = true;
      const o = (bal * rate) / 100 / 365;
      const c = (bal * Number(loan.interest_rate)) / 100 / 365;
      official += o;
      charged += c;
      const key = d.slice(0, 7);
      const m = monthMap.get(key) ?? { month: key, official: 0, charged: 0, forgone: 0 };
      m.official += o;
      m.charged += c;
      monthMap.set(key, m);
    }
    day.setDate(day.getDate() + 1);
  }
  const months = [...monthMap.values()].map((m) => ({
    month: m.month,
    official: round2(m.official),
    charged: round2(m.charged),
    forgone: round2(Math.max(0, m.official - m.charged)),
  }));
  const forgone = tax === "none" ? 0 : round2(Math.max(0, official - charged));
  return {
    opening,
    closing: balanceOn(sorted, endIso),
    lent,
    repaid,
    officialInterest: round2(official),
    chargedInterest: round2(charged),
    forgone,
    tax,
    dividendsTax: tax === "deemed_dividend" ? round2(forgone * DIVIDENDS_TAX_RATE) : 0,
    months: tax === "fringe_benefit" ? months : [],
    usesLatestRate,
  };
}

function dayBefore(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00`);
  d.setDate(d.getDate() - 1);
  return isoOf(d);
}

// ── ITR14 balance sheet ───────────────────────────────────────────────────────
// Field names from SARS IT-GEN-04-G01 revision 20: Micro Business 13.2.12,
// Small Business 14.2.20, Medium to Large 15.2.28 (assets and liabilities).

export interface LoanBalanceLine {
  label: string;
  /** Whole rands at the year end. */
  rands: number;
  side: "asset" | "liability";
}

function fieldFor(form: Itr14Form, loan: OwnerLoan): { label: string; side: "asset" | "liability" } {
  const side = loan.direction === "company_lent" ? "asset" : "liability";
  const free = Number(loan.interest_rate) === 0;
  if (form === "micro") {
    return side === "asset"
      ? { label: "Non-current assets – Long-term loans.", side }
      : { label: "Non-current liabilities – Long-term loans & provisions.", side };
  }
  if (form === "small") {
    return side === "asset"
      ? { label: free ? "Long term loans – interest free." : "Long term loans – interest bearing.", side }
      : { label: "Long-term loan.", side };
  }
  const where = loan.resident ? "Local" : "Foreign";
  return { label: `Long-term loans – interest ${free ? "free" : "bearing"}: Connected (${where}).`, side };
}

/** Year-end balances of the owners' loans, added up per ITR14 field. */
export function loanBalanceLines(
  form: Itr14Form,
  loans: OwnerLoan[],
  entriesByLoan: Record<string, LoanEntry[]>,
  endIso: string,
): LoanBalanceLine[] {
  const map = new Map<string, LoanBalanceLine>();
  for (const loan of loans) {
    const bal = balanceOn(entriesByLoan[loan.id] ?? [], endIso);
    if (bal <= 0) continue;
    const f = fieldFor(form, loan);
    const key = `${f.side}:${f.label}`;
    const line = map.get(key) ?? { label: f.label, rands: 0, side: f.side };
    line.rands += bal;
    map.set(key, line);
  }
  return [...map.values()]
    .map((l) => ({ ...l, rands: Math.round(l.rands) }))
    .sort((a, b) => (a.side === b.side ? 0 : a.side === "asset" ? -1 : 1));
}

/** Problem with an amount typed for a repayment, or null. */
export function repaymentError(amount: number, owed: number): string | null {
  if (!(amount > 0)) return "Enter an amount more than R0.";
  if (amount > owed + 0.005) return "That is more than is still owed on this loan.";
  return null;
}
