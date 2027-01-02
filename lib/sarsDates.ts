import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";
import { lastFinishedVatPeriod, shiftVatPeriod, vatPeriodLabel, vatReturnDue, type VatCategory } from "@/lib/vatPeriod";

// SARS filing-season dates — the ONE place these live. Screens, popups and
// notifications all read from here; never write 13 Jul / 23 Oct / 22 Jan
// inline anywhere else.
//
// SARS announces each filing season's dates (usually in June) and they can
// move from year to year. Add the new season here once SARS publishes it.
// A season that hasn't been added yet falls back to the newest known one,
// the same way taxDataForYear() falls back in lib/taxRules.ts.
//
// Keyed by the calendar year filing opens in, which is the year the tax year
// ENDS in (the 2025/26 tax year is filed in the 2026 season).
// Months are 0-based (JS Date): 0 = Jan, 6 = Jul, 9 = Oct.
//
// 2026 season source: sars.gov.za filing season 2026 announcement —
// auto-assessments 1–12 Jul, eFiling opens 13 Jul, non-provisional
// deadline 23 Oct 2026, provisional and trusts 22 Jan 2027.

type MonthDay = { month: number; day: number };

type FilingSeasonDates = {
  autoAssessmentStarts: MonthDay;
  eFilingOpens: MonthDay;
  nonProvisionalDeadline: MonthDay;
  /** Falls in January of the FOLLOWING calendar year. */
  provisionalDeadline: MonthDay;
};

export const FILING_SEASONS: Record<number, FilingSeasonDates> = {
  2026: {
    autoAssessmentStarts: { month: 6, day: 1 },
    eFilingOpens: { month: 6, day: 13 },
    nonProvisionalDeadline: { month: 9, day: 23 },
    provisionalDeadline: { month: 0, day: 22 },
  },
};

function seasonFor(seasonYear: number): FilingSeasonDates {
  if (FILING_SEASONS[seasonYear]) return FILING_SEASONS[seasonYear];
  const known = Object.keys(FILING_SEASONS).map(Number).sort((a, b) => b - a);
  return FILING_SEASONS[known[0]];
}

export type FilingSeason = {
  /** Last day of the tax year being filed (28 or 29 Feb). */
  taxYearEnd: Date;
  autoAssessmentStarts: Date;
  eFilingOpens: Date;
  nonProvisionalDeadline: Date;
  provisionalDeadline: Date;
};

/** Last day of February in `year` (29 in a leap year). */
export function lastDayOfFeb(year: number): Date {
  return new Date(year, 2, 0);
}

/**
 * Dates for the filing season that opens in `seasonYear`, i.e. for the tax
 * year ending in February of `seasonYear`. Pass `hour` to get the dates at a
 * set time of day (used for notification triggers).
 */
export function filingSeason(seasonYear: number, hour = 0): FilingSeason {
  const s = seasonFor(seasonYear);
  const at = (y: number, md: MonthDay) => new Date(y, md.month, md.day, hour, 0, 0);
  return {
    taxYearEnd: lastDayOfFeb(seasonYear),
    autoAssessmentStarts: at(seasonYear, s.autoAssessmentStarts),
    eFilingOpens: at(seasonYear, s.eFilingOpens),
    nonProvisionalDeadline: at(seasonYear, s.nonProvisionalDeadline),
    provisionalDeadline: at(seasonYear + 1, s.provisionalDeadline),
  };
}

/** Filing season for a tax year like "2025/26" (filed in 2026). */
export function filingSeasonForTaxYear(taxYear: string, hour = 0): FilingSeason {
  return filingSeason(parseInt(taxYear.split("/")[0], 10) + 1, hour);
}

/** The next non-provisional deadline on or after `today`. */
export function nextNonProvisionalDeadline(today: Date = new Date()): Date {
  const d = new Date(today);
  d.setHours(0, 0, 0, 0);
  const thisYear = filingSeason(d.getFullYear()).nonProvisionalDeadline;
  return d > thisYear ? filingSeason(d.getFullYear() + 1).nonProvisionalDeadline : thisYear;
}

/** The next provisional and trusts deadline on or after `today`. */
export function nextProvisionalDeadline(today: Date = new Date()): Date {
  const d = new Date(today);
  d.setHours(0, 0, 0, 0);
  // The deadline in January of this calendar year belongs to last year's season.
  const thisJan = filingSeason(d.getFullYear() - 1).provisionalDeadline;
  return d > thisJan ? filingSeason(d.getFullYear()).provisionalDeadline : thisJan;
}

/** "23 October" */
export function fmtDayMonth(d: Date): string {
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "long" });
}

/** "23 Oct 2026" */
export function fmtShortDate(d: Date): string {
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

// ─── SARS dates list (Phase 2, F14 and B9) ───────────────────────────────────
// The dates that apply to one person, worked out from how they earn. Only
// dates that apply are listed. A due date on a weekend or public holiday
// moves to the last business day before it (lib/publicHolidays.ts). Filing
// season dates are shown as announced, and as "to be confirmed" until SARS
// announces them (add them to FILING_SEASONS above).
//
// Individuals who are provisional taxpayers (the self-employed, and employees
// with side income), from the SARS provisional tax page:
//   1st payment (IRP6)  31 August, halfway through the tax year
//   2nd payment (IRP6)  last day of February, the end of the tax year
//   top-up (optional)   30 September after the year ends (Feb year end)
//   ITR12               the provisional deadline of the filing season
// Employees: the tax year end, the employer's IRP5s (EMP501 due 31 May), then
// auto-assessments and the filing deadline once SARS announces them.
// ─────────────────────────────────────────────────────────────────────────────


/** When the dates and rules above were last checked against SARS. */
export const SARS_DATES_CHECKED = "10 Dec 2026";
export const SARS_DATES_SOURCE =
  "SARS tax calendar, provisional tax and filing season pages";

/** payment = purple, return = gold, top-up = gold, year end = teal. */
export type SarsDateKind = "payment" | "return" | "topup" | "year_end";

export type SarsDate = {
  /** Stable id, also used for its reminder. */
  id: string;
  kind: SarsDateKind;
  /** null = to be confirmed (SARS hasn't announced it yet). */
  date: Date | null;
  title: string;
  detail: string;
  /** Extra line under the detail, for a date that needs a caveat. */
  note?: string;
};

export type SarsDatesInput = {
  earningType: "self_employed" | "employee" | "employer";
  /** Employees with side income are provisional taxpayers too. */
  hasSideIncome?: boolean;
  /** SARS's turnover tax registration date (profiles.turnover_tax_registered_on).
   *  A tax year on turnover tax has the two TT02 payments instead of IRP6. */
  turnoverTaxRegisteredOn?: string | null;
  /** A sole proprietor who runs payroll (services/payrollService.ts
   *  personPayrollDates): adds the EMP201s and EMP501s, less those in
   *  `done` (paid or sent). Self-employed only. */
  payroll?: { done: string[] } | null;
  /** A VAT-registered person's VAT category (profiles.vat_category): adds
   *  the VAT201 returns, same days as a company's. Null = not registered. */
  vatCategory?: VatCategory | null;
  today?: Date;
};

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const taxYearLabel = (startYear: number) => `${startYear}/${String(startYear + 1).slice(-2)}`;

export function isSeasonAnnounced(seasonYear: number): boolean {
  return !!FILING_SEASONS[seasonYear];
}

/** True when the tax year starting 1 March startYear is on turnover tax. */
function onTurnoverTax(registeredOn: string | null | undefined, startYear: number): boolean {
  if (!registeredOn) return false;
  const end = lastDayOfFeb(startYear + 1);
  const endIso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  return registeredOn.slice(0, 10) <= endIso;
}

/** The two turnover tax payments (TT02): same days as the IRP6, no top-up.
 *  SARS turnover tax guide TT-GEN-01-G01 (see lib/tt03.ts). */
function turnoverPaymentDates(startYear: number): SarsDate[] {
  const ty = taxYearLabel(startYear);
  return [
    {
      id: `tt02-1-${startYear}`,
      kind: "payment",
      date: lastBusinessDayOnOrBefore(new Date(startYear, 7, 31)),
      title: "1st turnover tax payment",
      detail: `TT02 for the ${ty} tax year`,
    },
    {
      id: `tt02-2-${startYear}`,
      kind: "payment",
      date: lastBusinessDayOnOrBefore(lastDayOfFeb(startYear + 1)),
      title: "2nd turnover tax payment",
      detail: `TT02 for the ${ty} tax year`,
    },
  ];
}

function provisionalDates(startYear: number, turnoverTax = false): SarsDate[] {
  const ty = taxYearLabel(startYear);
  const out: SarsDate[] = turnoverTax ? turnoverPaymentDates(startYear) : [
    {
      id: `irp6-1-${startYear}`,
      kind: "payment",
      date: lastBusinessDayOnOrBefore(new Date(startYear, 7, 31)),
      title: "1st provisional tax payment",
      detail: `IRP6 for the ${ty} tax year`,
    },
    {
      id: `irp6-2-${startYear}`,
      kind: "payment",
      date: lastBusinessDayOnOrBefore(lastDayOfFeb(startYear + 1)),
      title: "2nd provisional tax payment",
      detail: `IRP6 for the ${ty} tax year`,
    },
    {
      id: `irp6-3-${startYear}`,
      kind: "topup",
      date: lastBusinessDayOnOrBefore(new Date(startYear + 1, 8, 30)),
      title: "Top-up payment, if you owe more",
      detail: `Optional 3rd provisional payment for ${ty}`,
    },
  ];
  // The return for this tax year is filed in the season that opens in
  // startYear + 1, by the provisional deadline in the January after.
  const season = startYear + 1;
  if (isSeasonAnnounced(season) && turnoverTax) {
    // SARS turnover tax annual return page: a person's TT03 is filed in line
    // with the annual tax returns (filing season). The earlier deadline is
    // shown so it is never late. An ITR12 goes with it only for other income.
    const due = filingSeason(season).nonProvisionalDeadline;
    out.push({
      id: `tt03-${season}`,
      kind: "return",
      date: due,
      title: `Your ${season} turnover tax return (TT03)`,
      detail: `By ${fmtShortDate(due)}. At a SARS branch by appointment or by email. Add an ITR12 if you also had salary, interest, rent or other income.`,
    });
  } else if (isSeasonAnnounced(season)) {
    const due = filingSeason(season).provisionalDeadline;
    out.push({
      id: `itr12-prov-${season}`,
      kind: "return",
      date: due,
      title: `Your ${season} tax return (ITR12)`,
      detail: `Provisional taxpayers file by ${fmtShortDate(due)}`,
    });
  }
  return out;
}

function yearEnd(startYear: number): SarsDate {
  return {
    id: `year-end-${startYear}`,
    kind: "year_end",
    date: lastDayOfFeb(startYear + 1),
    title: "Your tax year ends",
    detail: `Expenses up to this date count for ${taxYearLabel(startYear)}`,
  };
}

function employeeDates(startYear: number): SarsDate[] {
  const season = startYear + 1;
  const out: SarsDate[] = [
    {
      id: `emp501-${season}`,
      kind: "return",
      date: lastBusinessDayOnOrBefore(new Date(season, 4, 31)),
      title: "Your IRP5 from your employer",
      detail: "Employers send SARS their payroll year-end return (EMP501) by this date",
    },
  ];
  if (isSeasonAnnounced(season)) {
    const s = filingSeason(season);
    out.push(
      {
        id: `auto-assess-${season}`,
        kind: "return",
        date: s.autoAssessmentStarts,
        title: "Auto-assessments start",
        detail: `SARS may fill in your ${season} tax return for you`,
      },
      {
        id: `itr12-${season}`,
        kind: "return",
        date: s.nonProvisionalDeadline,
        title: `Last day to file your ${season} tax return`,
        detail: "For employees who aren't provisional taxpayers",
      },
    );
  } else {
    out.push(
      {
        id: `auto-assess-${season}`,
        kind: "return",
        date: null,
        title: "Auto-assessments start",
        detail: "To be confirmed. SARS announces the filing season, usually in June.",
      },
      {
        id: `itr12-${season}`,
        kind: "return",
        date: null,
        title: `Last day to file your ${season} tax return`,
        detail: "To be confirmed. SARS announces the filing season, usually in June.",
      },
    );
  }
  return out;
}

/**
 * Upcoming SARS dates for one person over the next 12 months, soonest first.
 * Dates still to be confirmed come last.
 */
export function sarsDatesFor({
  earningType, hasSideIncome = false, turnoverTaxRegisteredOn = null, payroll = null, vatCategory = null, today = new Date(),
}: SarsDatesInput): SarsDate[] {
  const from = midnight(today);
  const until = new Date(from.getFullYear() + 1, from.getMonth(), from.getDate());
  // Tax year running now starts 1 March.
  const start = from.getMonth() >= 2 ? from.getFullYear() : from.getFullYear() - 1;
  const provisional = earningType !== "employee" || hasSideIncome;

  const all: SarsDate[] = [];
  for (const y of [start - 1, start, start + 1]) {
    all.push(yearEnd(y));
    if (provisional) all.push(...provisionalDates(y, earningType === "self_employed" && onTurnoverTax(turnoverTaxRegisteredOn, y)));
    if (earningType === "employee") all.push(...employeeDates(y));
  }
  // A sole proprietor's payroll: the same dates as a company's.
  if (payroll && earningType === "self_employed") {
    const y = from.getFullYear();
    const repeatUntil = new Date(from.getFullYear(), from.getMonth(), from.getDate() + COMPANY_REPEAT_DAYS);
    for (const yr of [y, y + 1]) all.push(...emp501Dates(yr));
    for (let k = 0; k <= 4; k++) {
      const d = emp201Date(y, from.getMonth() + k);
      if (d.date! < repeatUntil) all.push(d);
    }
  }

  // A VAT-registered freelancer or sole proprietor: the next VAT201s.
  if (vatCategory) {
    const repeatUntil = new Date(from.getFullYear(), from.getMonth(), from.getDate() + COMPANY_REPEAT_DAYS);
    let p = lastFinishedVatPeriod(vatCategory, from);
    for (let k = 0; k < 3; k++, p = shiftVatPeriod(p, 1)) {
      const due = vatReturnDue(p);
      if (due >= repeatUntil) break;
      all.push({ id: `vat-${p.end}`, kind: "return", date: due, title: "VAT return (VAT201)", detail: `${vatPeriodLabel(p)}, on eFiling` });
    }
  }

  const seen = new Set<string>(payroll?.done ?? []);
  const dated = all
    .filter((d) => d.date && d.date >= from && d.date < until)
    .sort((a, b) => a.date!.getTime() - b.date!.getTime());
  // Only the next unconfirmed season matters.
  const tbc = all.filter((d) => !d.date && d.id.endsWith(`-${start + 1}`));
  return [...dated, ...tbc].filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
}

/** Whole days from today until `date` (0 = today). */
export function daysUntil(date: Date, today: Date = new Date()): number {
  return Math.round((midnight(date).getTime() - midnight(today).getTime()) / 86_400_000);
}

// ─── Company SARS dates (Phase 2, part 5: C15) ────────────────────────────────
// Only the dates that apply to one company, from its year end and what it is
// registered for. Sources: SARS tax calendar, PAYE, VAT, provisional tax and
// dividends tax pages, checked 10 Dec 2026.
//
// - Provisional tax (IRP6): 1st payment on the last day of the 6th month of
//   the financial year, 2nd on its last day. Optional top-up: 7 months after
//   a February year end (30 September), 6 months after any other.
// - ITR14: within 12 months of year end.
// - Turnover tax (a February year end only): two TT02 payments, on the last
//   business day of August and of February, no top-up. Instead of the ITR14,
//   the TT03 annual return, also due 12 months after year end, submitted at a
//   SARS office by appointment. Source: SARS annual return page and Notice
//   7422 (Government Gazette 54598, 30 Apr 2026), checked 30 Dec 2026.
// - EMP201: by the 7th of each month, for the month before.
// - EMP501: interim by 31 October (March to August), annual by 31 May.
// - VAT201: last business day of the month after the VAT period (eFiling).
// - Dividends tax: last business day of the month after the dividend is paid.
// Every due date on a weekend or public holiday moves to the business day
// before it. Monthly and two-monthly returns show for the next 90 days only,
// so the list isn't twelve EMP201s long.
// ─────────────────────────────────────────────────────────────────────────────

// Turnover tax return (TT03) wording, shared by the SARS dates row and its
// screen (app/turnover-tax-return.tsx).
export const TT03_TITLE = "Turnover tax return (TT03)";
export const TT03_HOW = "Submitted at a SARS office by appointment, unless SARS agrees to another method.";
export const TT03_ITR14_NOTE =
  "You may also need to file a company tax return (ITR14) if you were on turnover tax for only part of the year, earned income that turnover tax does not cover, or SARS asks you for one.";
export const TT03_SOURCE = "SARS annual return page and Notice 7422";
export const TT03_CHECKED = "30 Dec 2026";
/** Next to every mention of the ITR14 pack before a company pays. */
export const TT03_PLAN_NOTE = "Companies on turnover tax usually file a TT03 instead.";
export const TT03_URL = "https://www.sars.gov.za/types-of-tax/turnover-tax/annual-return/";

/** How far ahead monthly and two-monthly returns are listed. */
export const COMPANY_REPEAT_DAYS = 90;

export type CompanyDatesInput = {
  yearEndMonth: number;
  /** Has staff on payroll: EMP201 and EMP501 apply. */
  hasPayroll: boolean;
  /** VAT category when VAT registered with two-monthly periods. */
  vatCategory?: "A" | "B" | null;
  /** Unpaid dividends tax, one date each. */
  dividendsTax?: { id: string; due: Date; detail: string }[];
  /** Registered for turnover tax (C4): its two payments, no top-up. */
  turnoverTax?: boolean;
  /** Ids already dealt with (an EMP201 marked as paid, an EMP501 sent). */
  done?: string[];
  today?: Date;
};

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Last day of the month `offset` months after `month0` (0-based) of `year`. */
const monthEnd = (year: number, month0: number, offset = 0) => new Date(year, month0 + offset + 1, 0);

function companyYearDates(yearEndMonth: number, endYear: number, turnoverTax = false): SarsDate[] {
  const m0 = yearEndMonth - 1; // year-end month, 0-based
  const end = monthEnd(endYear, m0);
  const startYear = endYear - 1;
  const ty = `${startYear}/${String(endYear).slice(-2)}`;
  const feb = yearEndMonth === 2;
  const tax = turnoverTax ? "Turnover tax" : "Company tax";
  const all: SarsDate[] = [
    {
      id: `co-irp6-1-${endYear}`,
      kind: "payment",
      // Six months into the year: the year starts the month after year end.
      date: lastBusinessDayOnOrBefore(monthEnd(startYear, m0, 6)),
      title: turnoverTax ? "1st turnover tax payment (TT02)" : "1st provisional payment (IRP6)",
      detail: `${tax} for ${ty}`,
    },
    {
      id: `co-irp6-2-${endYear}`,
      kind: "payment",
      date: lastBusinessDayOnOrBefore(end),
      title: turnoverTax ? "2nd turnover tax payment (TT02)" : "2nd provisional payment (IRP6)",
      detail: `${tax} for ${ty}`,
    },
    {
      id: `co-irp6-3-${endYear}`,
      kind: "topup",
      date: lastBusinessDayOnOrBefore(monthEnd(endYear, m0, feb ? 7 : 6)),
      title: "Top-up payment, if you owe more",
      detail: `Optional, for ${ty}`,
    },
    {
      id: `co-ye-${endYear}`,
      kind: "year_end",
      date: end,
      title: "Financial year ends",
      detail: `Expenses up to this date count for ${ty}`,
    },
    turnoverTax
      ? {
          // Replaces the ITR14 by default; the note says when both apply.
          id: `co-tt03-${endYear}`,
          kind: "return",
          date: lastBusinessDayOnOrBefore(monthEnd(endYear, m0, 12)),
          title: TT03_TITLE,
          detail: `For the year that ended ${SHORT_MONTHS[m0]} ${endYear}. ${TT03_HOW}`,
          note: TT03_ITR14_NOTE,
        }
      : {
          id: `co-itr14-${endYear}`,
          kind: "return",
          date: lastBusinessDayOnOrBefore(monthEnd(endYear, m0, 12)),
          title: "Company tax return (ITR14)",
          detail: `For the year that ended ${SHORT_MONTHS[m0]} ${endYear}`,
        },
  ];
  // Turnover tax has two payments and no top-up. The payment ids stay
  // co-irp6-* so reminders and paid marks carry over.
  return turnoverTax ? all.filter((d) => d.kind !== "topup") : all;
}

function emp501Dates(year: number): SarsDate[] {
  return [
    {
      id: `co-emp501-annual-${year}`,
      kind: "return",
      date: lastBusinessDayOnOrBefore(new Date(year, 4, 31)),
      title: "Payroll year-end check (EMP501)",
      detail: `Staff IRP5s for March ${year - 1} to Feb ${year}`,
    },
    {
      id: `co-emp501-interim-${year}`,
      kind: "return",
      date: lastBusinessDayOnOrBefore(new Date(year, 9, 31)),
      title: "Payroll mid-year check (EMP501)",
      detail: `March to August ${year}`,
    },
  ];
}

/** EMP201 for the month before `month0` of `year`, due by the 7th. */
function emp201Date(year: number, month0: number): SarsDate {
  const forMonth = new Date(year, month0 - 1, 1);
  return {
    id: `co-emp201-${forMonth.getFullYear()}-${forMonth.getMonth() + 1}`,
    kind: "return",
    date: lastBusinessDayOnOrBefore(new Date(year, month0, 7)),
    title: "Payroll return (EMP201)",
    detail: `PAYE, UIF and SDL for ${LONG_MONTHS[forMonth.getMonth()]}`,
  };
}

/** Upcoming SARS dates for one company over the next 12 months, soonest first. */
export function companySarsDatesFor({
  yearEndMonth,
  hasPayroll,
  vatCategory = null,
  dividendsTax = [],
  turnoverTax = false,
  done = [],
  today = new Date(),
}: CompanyDatesInput): SarsDate[] {
  const from = midnight(today);
  const until = new Date(from.getFullYear() + 1, from.getMonth(), from.getDate());
  const repeatUntil = new Date(from.getFullYear(), from.getMonth(), from.getDate() + COMPANY_REPEAT_DAYS);
  const y = from.getFullYear();

  const all: SarsDate[] = [];
  for (const endYear of [y - 1, y, y + 1, y + 2]) all.push(...companyYearDates(yearEndMonth, endYear, turnoverTax));
  if (hasPayroll) {
    for (const yr of [y, y + 1]) all.push(...emp501Dates(yr));
    for (let k = 0; k <= 4; k++) {
      const d = emp201Date(y, from.getMonth() + k);
      if (d.date! < repeatUntil) all.push(d);
    }
  }
  if (vatCategory) {
    let p = lastFinishedVatPeriod(vatCategory, from);
    for (let k = 0; k < 3; k++, p = shiftVatPeriod(p, 1)) {
      const due = vatReturnDue(p);
      if (due >= repeatUntil) break;
      all.push({
        id: `co-vat-${p.end}`,
        kind: "return",
        date: due,
        title: "VAT return (VAT201)",
        detail: `${vatPeriodLabel(p)}, on eFiling`,
      });
    }
  }
  for (const d of dividendsTax) {
    all.push({ id: `co-dwt-${d.id}`, kind: "payment", date: lastBusinessDayOnOrBefore(d.due), title: "Dividends tax", detail: d.detail });
  }

  const seen = new Set<string>(done);
  return all
    .filter((d) => d.date && d.date >= from && d.date < until)
    .sort((a, b) => a.date!.getTime() - b.date!.getTime() || a.title.localeCompare(b.title))
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
}

/** Dividends tax is due by the last business day of the month after payment. */
export function dividendsTaxDue(paidOn: Date): Date {
  return lastBusinessDayOnOrBefore(new Date(paidOn.getFullYear(), paidOn.getMonth() + 2, 0));
}
