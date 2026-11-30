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
