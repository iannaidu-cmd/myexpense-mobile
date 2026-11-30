import {
  activeFilterCount,
  applyExpenseFilters,
  dateFilterForTaxYear,
  rangeForDateKey,
  type ExpenseFilters,
} from "@/lib/expenseFilters";

const today = new Date(2026, 10, 30); // 30 Nov 2026
const base: ExpenseFilters = {
  sortBy: "date_desc",
  dateKey: "all",
  customRange: { start: "2026-09-01", end: "2026-10-31" },
  category: null,
  deductible: "all",
};

const rows = [
  { id: "a", expense_date: "2026-09-05", amount: 100, category: "Equipment & Tools", is_deductible: true },
  { id: "b", expense_date: "2026-10-20", amount: 50, category: "Equipment & Tools", is_deductible: false },
  { id: "c", expense_date: "2026-11-02", amount: 300, category: "Professional Fees", is_deductible: true },
  { id: "d", expense_date: "2026-02-10", amount: 20, category: "Professional Fees", is_deductible: true },
];
const ids = (r: { id: string }[]) => r.map((x) => x.id);

describe("rangeForDateKey", () => {
  it("covers the expected dates", () => {
    expect(rangeForDateKey("all", base.customRange, today)).toBeNull();
    expect(rangeForDateKey("thisMonth", base.customRange, today)).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(rangeForDateKey("lastMonth", base.customRange, today)).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(rangeForDateKey("thisQuarter", base.customRange, today)).toEqual({ start: "2026-09-01", end: "2026-11-30" });
    expect(rangeForDateKey("thisTaxYear", base.customRange, today)).toEqual({ start: "2026-03-01", end: "2027-02-28" });
    expect(rangeForDateKey("lastTaxYear", base.customRange, today)).toEqual({ start: "2025-03-01", end: "2026-02-28" });
    expect(rangeForDateKey("custom", base.customRange, today)).toEqual(base.customRange);
  });
});

describe("applyExpenseFilters", () => {
  it("returns everything newest first by default", () => {
    expect(ids(applyExpenseFilters(rows, base, today))).toEqual(["c", "b", "a", "d"]);
  });
  it("filters by category, dates and deductibility together", () => {
    expect(ids(applyExpenseFilters(rows, { ...base, category: "Equipment & Tools" }, today))).toEqual(["b", "a"]);
    expect(ids(applyExpenseFilters(rows, { ...base, dateKey: "custom" }, today))).toEqual(["b", "a"]);
    expect(ids(applyExpenseFilters(rows, { ...base, dateKey: "custom", deductible: "deductible" }, today))).toEqual(["a"]);
    expect(ids(applyExpenseFilters(rows, { ...base, deductible: "non" }, today))).toEqual(["b"]);
  });
  it("sorts by amount and date", () => {
    expect(ids(applyExpenseFilters(rows, { ...base, sortBy: "amount_desc" }, today))).toEqual(["c", "a", "b", "d"]);
    expect(ids(applyExpenseFilters(rows, { ...base, sortBy: "date_asc" }, today))).toEqual(["d", "a", "b", "c"]);
  });
});

describe("dateFilterForTaxYear", () => {
  it("maps tax years to date filters", () => {
    expect(dateFilterForTaxYear("2026/27", today)).toEqual({ dateKey: "thisTaxYear" });
    expect(dateFilterForTaxYear("2025/26", today)).toEqual({ dateKey: "lastTaxYear" });
    expect(dateFilterForTaxYear("2024/25", today)).toEqual({
      dateKey: "custom",
      customRange: { start: "2024-03-01", end: "2025-02-28" },
    });
  });
});

it("activeFilterCount ignores the deductible chip", () => {
  expect(activeFilterCount(base)).toBe(0);
  expect(activeFilterCount({ ...base, deductible: "non" })).toBe(0);
  expect(activeFilterCount({ ...base, category: "Professional Fees", dateKey: "lastMonth" })).toBe(2);
});
