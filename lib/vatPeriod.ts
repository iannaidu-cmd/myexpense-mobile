// SARS two-monthly VAT periods (Category A and B), plus the date-range
// helpers the VAT summary uses to load and label a period.
//
// Category A: periods end on the last day of odd months
//   (Dec–Jan, Feb–Mar, Apr–May, Jun–Jul, Aug–Sep, Oct–Nov).
// Category B: periods end on the last day of even months
//   (Jan–Feb, Mar–Apr, May–Jun, Jul–Aug, Sep–Oct, Nov–Dec).
//
// Category C (monthly) users can use the "This month" or custom dates view.

import { localISODate } from "@/lib/dateInput";
import { taxYearForDate } from "@/lib/taxRules";
import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";

export type VatCategory = "A" | "B";

export interface DateRange {
  /** "YYYY-MM-DD", inclusive */
  start: string;
  /** "YYYY-MM-DD", inclusive */
  end: string;
}

function rangeFromStartMonth(year: number, startMonth0: number): DateRange {
  // Date() normalises out-of-range months (-1 → December last year, 12 → January next year).
  const start = new Date(year, startMonth0, 1);
  const end = new Date(year, startMonth0 + 2, 0); // day 0 = last day of the second month
  return { start: localISODate(start), end: localISODate(end) };
}

/** The VAT period (for this category) that `date` falls in. */
export function vatPeriodContaining(category: VatCategory, date: Date): DateRange {
  const month1 = date.getMonth() + 1;
  const endsOnOdd = category === "A";
  const isOdd = month1 % 2 === 1;
  const endMonth1 = isOdd === endsOnOdd ? month1 : month1 + 1;
  return rangeFromStartMonth(date.getFullYear(), endMonth1 - 2);
}

/** Move a two-month period back (negative) or forward (positive) by `n` periods. */
export function shiftVatPeriod(period: DateRange, n: number): DateRange {
  const [y, m] = period.start.split("-").map(Number);
  return rangeFromStartMonth(y, m - 1 + n * 2);
}

/**
 * The most recent VAT period that has fully ended on `today`: the one a
 * user is filing a return for. On 30 Nov a Category B user gets Sep–Oct.
 */
export function lastFinishedVatPeriod(category: VatCategory, today: Date = new Date()): DateRange {
  return shiftVatPeriod(vatPeriodContaining(category, today), -1);
}

/** Calendar month that `date` falls in. */
export function monthContaining(date: Date): DateRange {
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { start: localISODate(start), end: localISODate(end) };
}

/** SA tax year "2026/27" → 1 Mar 2026 to the last day of Feb 2027. */
export function taxYearRange(taxYear: string): DateRange {
  const startYear = parseInt(taxYear.split("/")[0], 10);
  return {
    start: `${startYear}-03-01`,
    end: localISODate(new Date(startYear + 1, 2, 0)),
  };
}

/** Every tax year a date range touches, oldest first. */
export function taxYearsInRange(range: DateRange): string[] {
  const first = parseInt(taxYearForDate(range.start).split("/")[0], 10);
  const last = parseInt(taxYearForDate(range.end).split("/")[0], 10);
  const years: string[] = [];
  for (let y = first; y <= last; y++) years.push(`${y}/${String(y + 1).slice(-2)}`);
  return years;
}

export function isInRange(dateStr: string, range: DateRange): boolean {
  const d = dateStr.slice(0, 10);
  return d >= range.start && d <= range.end;
}

function parse(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "Sep–Oct 2026", or "Dec 2026–Jan 2027" across a year end. */
export function vatPeriodLabel(period: DateRange): string {
  const s = parse(period.start);
  const e = parse(period.end);
  const mon = (d: Date) => d.toLocaleDateString("en-ZA", { month: "short" });
  return s.getFullYear() === e.getFullYear()
    ? `${mon(s)}–${mon(e)} ${e.getFullYear()}`
    : `${mon(s)} ${s.getFullYear()}–${mon(e)} ${e.getFullYear()}`;
}

/** "1 Sep 2026 to 31 Oct 2026" */
export function rangeLabel(range: DateRange): string {
  const f = (iso: string) =>
    parse(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
  return `${f(range.start)} to ${f(range.end)}`;
}

// ─── VAT201 due dates ────────────────────────────────────────────────────────
// SARS: a VAT201 filed and paid on eFiling is due by the last business day
// of the month after the VAT period ends (e.g. Nov–Dec is due by the last
// business day of January).
// ─────────────────────────────────────────────────────────────────────────────

/** Last business day of the month after the period ends. */
export function vatReturnDue(period: DateRange): Date {
  const end = parse(period.end);
  return lastBusinessDayOnOrBefore(new Date(end.getFullYear(), end.getMonth() + 2, 0));
}

/**
 * The VAT period whose return is due next: the period that just ended until
 * its return date has passed, then the period running now.
 */
export function nextVatReturn(category: VatCategory, today: Date = new Date()): { period: DateRange; due: Date } {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const finished = lastFinishedVatPeriod(category, day);
  const due = vatReturnDue(finished);
  if (day <= due) return { period: finished, due };
  const current = vatPeriodContaining(category, day);
  return { period: current, due: vatReturnDue(current) };
}
