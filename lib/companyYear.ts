// ─── Company financial year (Phase 2, part 5) ─────────────────────────────────
// A company's year of assessment is its financial year, which ends on the
// last day of its year-end month (companies.year_end_month). SARS names it
// by the calendar year it ends in: a year ending 30 June 2027 is the 2027
// year of assessment.
//
// The app's year picker works in personal tax years (March to February,
// "2026/27"). For a company, "2026/27" means the financial year that ends in
// 2027, so a February year end lines up exactly with the personal tax year.
//
// Every company figure (Home, Reports, provisional tax, the ITR14 pack) reads
// its dates from here so they all add up the same records.
// ─────────────────────────────────────────────────────────────────────────────

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface CompanyYear {
  /** First day, local midnight. */
  start: Date;
  /** Last day, local midnight. */
  end: Date;
  /** Calendar year the financial year ends in (the year of assessment). */
  endYear: number;
  /** 1 to 12 */
  yearEndMonth: number;
  /** "2026/27": the same label the year picker uses. */
  label: string;
  /** "YYYY-MM-DD" bounds, for comparing with record dates. */
  startIso: string;
  endIso: string;
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Last day of `month` (1 to 12) in `year`. */
export function lastDayOfMonth(year: number, month: number): Date {
  return new Date(year, month, 0);
}

/** The financial year that ends in `endYear`. */
export function companyYearEnding(yearEndMonth: number, endYear: number): CompanyYear {
  const m = Math.min(Math.max(Math.round(yearEndMonth) || 2, 1), 12);
  const end = lastDayOfMonth(endYear, m);
  const start = new Date(endYear - 1, m, 1); // the month after year end, a year earlier
  return {
    start,
    end,
    endYear,
    yearEndMonth: m,
    label: `${endYear - 1}/${String(endYear).slice(-2)}`,
    startIso: iso(start),
    endIso: iso(end),
  };
}

/** The financial year a date falls in. */
export function companyYearFor(yearEndMonth: number, date: Date = new Date()): CompanyYear {
  const m = Math.min(Math.max(Math.round(yearEndMonth) || 2, 1), 12);
  // Months after the year-end month belong to the year ending next calendar year.
  const endYear = date.getMonth() + 1 > m ? date.getFullYear() + 1 : date.getFullYear();
  return companyYearEnding(m, endYear);
}

/** The company's financial year for a year-picker label ("2026/27" = the year
 *  ending in 2027). Falls back to the year running today. */
export function companyYearForLabel(yearEndMonth: number, taxYearLabel: string): CompanyYear {
  const first = Number(taxYearLabel.slice(0, 4));
  if (!Number.isFinite(first) || first < 2000) return companyYearFor(yearEndMonth);
  return companyYearEnding(yearEndMonth, first + 1);
}

/** Whether a "YYYY-MM-DD" (or longer ISO) date falls in the year. */
export function inCompanyYear(dateStr: string | null | undefined, y: CompanyYear): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= y.startIso && d <= y.endIso;
}

/** "February year end" */
export function yearEndLabel(yearEndMonth: number): string {
  return `${MONTHS_LONG[(yearEndMonth - 1 + 12) % 12]} year end`;
}

/** "Year ending 28 Feb 2027" */
export function yearEndingLabel(y: CompanyYear): string {
  return `Year ending ${y.end.getDate()} ${MONTHS_SHORT[y.end.getMonth()]} ${y.endYear}`;
}

export const MONTH_NAMES = MONTHS_LONG;
export const MONTH_SHORT = MONTHS_SHORT;
