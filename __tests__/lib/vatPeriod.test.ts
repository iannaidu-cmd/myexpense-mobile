import {
  isInRange,
  lastFinishedVatPeriod,
  shiftVatPeriod,
  taxYearRange,
  taxYearsInRange,
  vatPeriodContaining,
  vatPeriodLabel,
} from "@/lib/vatPeriod";

describe("vatPeriodContaining", () => {
  it("Category B: periods end on even months", () => {
    expect(vatPeriodContaining("B", new Date(2026, 8, 15))).toEqual({ start: "2026-09-01", end: "2026-10-31" });
    expect(vatPeriodContaining("B", new Date(2026, 9, 31))).toEqual({ start: "2026-09-01", end: "2026-10-31" });
    expect(vatPeriodContaining("B", new Date(2026, 0, 10))).toEqual({ start: "2026-01-01", end: "2026-02-28" });
    expect(vatPeriodContaining("B", new Date(2026, 11, 1))).toEqual({ start: "2026-11-01", end: "2026-12-31" });
  });

  it("Category A: periods end on odd months, Dec–Jan crosses the year", () => {
    expect(vatPeriodContaining("A", new Date(2026, 9, 5))).toEqual({ start: "2026-10-01", end: "2026-11-30" });
    expect(vatPeriodContaining("A", new Date(2027, 0, 20))).toEqual({ start: "2026-12-01", end: "2027-01-31" });
    expect(vatPeriodContaining("A", new Date(2026, 11, 20))).toEqual({ start: "2026-12-01", end: "2027-01-31" });
  });

  it("handles leap-year February", () => {
    expect(vatPeriodContaining("A", new Date(2028, 1, 10))).toEqual({ start: "2028-02-01", end: "2028-03-31" });
    expect(vatPeriodContaining("B", new Date(2028, 1, 10))).toEqual({ start: "2028-01-01", end: "2028-02-29" });
  });
});

describe("lastFinishedVatPeriod", () => {
  it("on 30 Nov a Category B user files Sep–Oct", () => {
    expect(lastFinishedVatPeriod("B", new Date(2026, 10, 30))).toEqual({ start: "2026-09-01", end: "2026-10-31" });
  });
  it("on 10 Feb a Category A user files Dec–Jan", () => {
    expect(lastFinishedVatPeriod("A", new Date(2027, 1, 10))).toEqual({ start: "2026-12-01", end: "2027-01-31" });
  });
});

describe("shiftVatPeriod", () => {
  it("steps by two months across year ends", () => {
    const sepOct = { start: "2026-09-01", end: "2026-10-31" };
    expect(shiftVatPeriod(sepOct, 1)).toEqual({ start: "2026-11-01", end: "2026-12-31" });
    expect(shiftVatPeriod(sepOct, 2)).toEqual({ start: "2027-01-01", end: "2027-02-28" });
    expect(shiftVatPeriod(sepOct, -5)).toEqual({ start: "2025-11-01", end: "2025-12-31" });
  });
});

describe("tax year helpers", () => {
  it("taxYearRange covers 1 Mar to end Feb", () => {
    expect(taxYearRange("2027/28")).toEqual({ start: "2027-03-01", end: "2028-02-29" });
  });
  it("taxYearsInRange lists every tax year a Feb–Mar period touches", () => {
    expect(taxYearsInRange({ start: "2027-02-01", end: "2027-03-31" })).toEqual(["2026/27", "2027/28"]);
    expect(taxYearsInRange({ start: "2026-09-01", end: "2026-10-31" })).toEqual(["2026/27"]);
  });
});

describe("labels and range checks", () => {
  it("labels periods", () => {
    expect(vatPeriodLabel({ start: "2026-09-01", end: "2026-10-31" })).toMatch(/Sep.*Oct 2026/);
    expect(vatPeriodLabel({ start: "2026-12-01", end: "2027-01-31" })).toMatch(/Dec 2026.*Jan 2027/);
  });
  it("isInRange is inclusive and ignores time parts", () => {
    const r = { start: "2026-09-01", end: "2026-10-31" };
    expect(isInRange("2026-09-01", r)).toBe(true);
    expect(isInRange("2026-10-31T10:00:00Z", r)).toBe(true);
    expect(isInRange("2026-11-01", r)).toBe(false);
  });
});
