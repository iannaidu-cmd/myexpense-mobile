// Filters and sort for Expense history (set on the Filter & sort screen, or
// from Category breakdown). Pure so it can be unit tested; the chosen values
// live in stores/expenseFilterStore.ts.

import { canonicalCategory } from "@/lib/itr12Summary";
import { getCurrentTaxYear } from "@/lib/taxRules";
import { isInRange, monthContaining, taxYearRange, type DateRange } from "@/lib/vatPeriod";
import { localISODate } from "@/lib/dateInput";

export type SortKey = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
export type DateKey =
  | "all"
  | "thisMonth"
  | "lastMonth"
  | "thisQuarter"
  | "thisTaxYear"
  | "lastTaxYear"
  | "custom";
export type DeductibleKey = "all" | "deductible" | "non";

export interface ExpenseFilters {
  sortBy: SortKey;
  dateKey: DateKey;
  /** Only used when dateKey is "custom". */
  customRange: DateRange;
  /** Canonical category label, or null for every category. */
  category: string | null;
  deductible: DeductibleKey;
}

export const DATE_OPTIONS: { key: DateKey; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "thisMonth", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "thisQuarter", label: "Last 3 months" },
  { key: "thisTaxYear", label: "This tax year" },
  { key: "lastTaxYear", label: "Last tax year" },
  { key: "custom", label: "Pick dates" },
];

function previousTaxYear(taxYear: string): string {
  const y = parseInt(taxYear.split("/")[0], 10) - 1;
  return `${y}/${String(y + 1).slice(-2)}`;
}

/** The dates a filter covers, or null for all time. */
export function rangeForDateKey(key: DateKey, custom: DateRange, today: Date = new Date()): DateRange | null {
  switch (key) {
    case "all":
      return null;
    case "thisMonth":
      return monthContaining(today);
    case "lastMonth":
      return monthContaining(new Date(today.getFullYear(), today.getMonth() - 1, 1));
    case "thisQuarter":
      // The current month and the two before it.
      return {
        start: localISODate(new Date(today.getFullYear(), today.getMonth() - 2, 1)),
        end: monthContaining(today).end,
      };
    case "thisTaxYear":
      return taxYearRange(getCurrentTaxYear(today));
    case "lastTaxYear":
      return taxYearRange(previousTaxYear(getCurrentTaxYear(today)));
    case "custom":
      return custom;
  }
}

/** The DateKey that shows a given tax year, falling back to custom dates. */
export function dateFilterForTaxYear(taxYear: string, today: Date = new Date()): { dateKey: DateKey; customRange?: DateRange } {
  const current = getCurrentTaxYear(today);
  if (taxYear === current) return { dateKey: "thisTaxYear" };
  if (taxYear === previousTaxYear(current)) return { dateKey: "lastTaxYear" };
  return { dateKey: "custom", customRange: taxYearRange(taxYear) };
}

export function applyExpenseFilters<
  T extends { expense_date: string; amount: number | string; category: string | null; is_deductible: boolean },
>(rows: T[], f: ExpenseFilters, today: Date = new Date()): T[] {
  const range = rangeForDateKey(f.dateKey, f.customRange, today);
  const out = rows.filter((e) => {
    if (range && !isInRange(e.expense_date, range)) return false;
    if (f.category && canonicalCategory(e.category) !== f.category) return false;
    if (f.deductible === "deductible" && !e.is_deductible) return false;
    if (f.deductible === "non" && e.is_deductible) return false;
    return true;
  });
  const byDate = (a: T, b: T) => a.expense_date.localeCompare(b.expense_date);
  const byAmount = (a: T, b: T) => Number(a.amount) - Number(b.amount);
  switch (f.sortBy) {
    case "date_asc":
      return out.sort(byDate);
    case "date_desc":
      return out.sort((a, b) => byDate(b, a));
    case "amount_asc":
      return out.sort(byAmount);
    case "amount_desc":
      return out.sort((a, b) => byAmount(b, a));
  }
}

/** How many filters differ from the defaults (sort, dates, category). */
export function activeFilterCount(f: ExpenseFilters): number {
  return [f.sortBy !== "date_desc", f.dateKey !== "all", f.category !== null].filter(Boolean).length;
}
