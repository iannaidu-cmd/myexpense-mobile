import { allowanceMethod, assetYear, assetsYearTotals, type AssetInput } from "@/lib/assets";
import { companyTaxFor, dividendsTax, provisionalPlan } from "@/lib/companyFigures";
import { companyYearEnding } from "@/lib/companyYear";

const fy27 = companyYearEnding(2, 2027);
const a = (p: Partial<AssetInput>): AssetInput => ({
  cost: 0, in_use_on: "2026-03-01", method: "full", useful_life_years: null, sold_on: null, sold_for: null, ...p,
});

describe("allowance method", () => {
  it("small business asset: 50/30/20 for a small business corporation, else wear and tear", () => {
    expect(allowanceMethod("small_business", { sbc: true })).toBe("s12e_50_30_20");
    expect(allowanceMethod("small_business", { sbc: false })).toBe("wear_and_tear");
  });
  it("manufacturing: full for SBC, 40/20/20/20 new, 20% used", () => {
    expect(allowanceMethod("manufacturing", { sbc: true })).toBe("full");
    expect(allowanceMethod("manufacturing", { sbc: false })).toBe("s12c_new");
    expect(allowanceMethod("manufacturing", { sbc: false, newAndUnused: false })).toBe("s12c_used");
  });
  it("small solar in full", () => {
    expect(allowanceMethod("renewable", { sbc: false, smallSolar: true })).toBe("full");
    expect(allowanceMethod("renewable", { sbc: false })).toBe("s12b_50_30_20");
  });
});

describe("prototype asset register (C5, L3)", () => {
  const laptop = a({ cost: 24000, method: "wear_and_tear", useful_life_years: 3 });
  const bakkie = a({ cost: 310000, in_use_on: "2024-06-01", method: "s12e_50_30_20" });
  const tools = a({ cost: 18500, in_use_on: "2026-04-01", method: "s12e_50_30_20" });
  it("each asset's claim this year", () => {
    expect(assetYear(laptop, 2, fy27).allowance).toBe(8000);
    expect(assetYear(bakkie, 2, fy27).allowance).toBe(62000);
    expect(assetYear(tools, 2, fy27).allowance).toBe(9250);
  });
  it("adds up to R79 250", () => {
    expect(assetsYearTotals([laptop, bakkie, tools], 2, fy27).net).toBe(79250);
  });
});

describe("wear and tear", () => {
  it("first year apportioned by months used", () => {
    const x = a({ cost: 12000, in_use_on: "2026-09-15", method: "wear_and_tear", useful_life_years: 3 });
    expect(assetYear(x, 2, fy27).allowance).toBe(2000); // 6 of 12 months of R4 000
    expect(assetYear(x, 2, companyYearEnding(2, 2030)).allowance).toBe(2000); // the rest in year 4
    expect(assetYear(x, 2, companyYearEnding(2, 2031)).allowance).toBe(0);
  });
});

describe("selling", () => {
  const bakkie = a({ cost: 310000, in_use_on: "2024-06-01", method: "s12e_50_30_20", sold_on: "2026-10-15", sold_for: 220000 });
  it("sold for more than is left to claim: the difference counts as income", () => {
    // Claimed 50% and 30% before: R62 000 left. Sold for R220 000.
    const y = assetYear(bakkie, 2, fy27);
    expect(y.allowance).toBe(0);
    expect(y.recoupment).toBe(158000);
    expect(assetsYearTotals([bakkie], 2, fy27).net).toBe(-158000);
  });
  it("sold for less: the shortfall is a deduction", () => {
    const y = assetYear({ ...bakkie, sold_for: 50000 }, 2, fy27);
    expect(y.lossOnSale).toBe(12000);
  });
  it("nothing after the year of sale", () => {
    expect(assetYear(bakkie, 2, companyYearEnding(2, 2028)).allowance).toBe(0);
  });
});

describe("design checks (brief 7.2)", () => {
  it("company tax R61 300 on R564 185 at small business rates", () => {
    const yes = { owners_all_people: true, owners_hold_other_shares: false, investment_or_personal_services_over_20pct: false };
    expect(companyTaxFor({ income: 564185, deductions: 0 }, yes, 0, "2027-02-28").tax).toBe(61300);
  });
  it("2nd provisional payment R61 300 less R28 900 = R32 400", () => {
    expect(provisionalPlan(61300, [{ period: 1, amount: 28900 }], false).second.estimate).toBe(32400);
  });
  it("R50 000 dividend: R10 000 tax, none for an SA company", () => {
    expect(dividendsTax(50000, "sa_person")).toBe(10000);
    expect(dividendsTax(50000, "sa_company")).toBe(0);
  });
});

describe("zone buildings (SARS limits checked 30 Dec 2026)", () => {
  it("special economic zone: 10% a year, nothing for years starting on or after 1 Jan 2031", () => {
    const b = a({ cost: 1_000_000, in_use_on: "2027-03-01", method: "s12s" });
    expect(assetYear(b, 2, companyYearEnding(2, 2028)).allowance).toBe(100000);
    expect(assetYear(b, 2, companyYearEnding(2, 2031)).allowance).toBe(100000); // starts 1 Mar 2030
    expect(assetYear(b, 2, companyYearEnding(2, 2032)).allowance).toBe(0); // starts 1 Mar 2031
    // December year end: the year starting 1 Jan 2031 gets nothing.
    expect(assetYear(a({ cost: 1_000_000, in_use_on: "2027-01-10", method: "s12s" }), 12, companyYearEnding(12, 2031)).allowance).toBe(0);
  });
  it("urban development zone: the four kinds", () => {
    expect(allowanceMethod("udz_building", { sbc: false, udzKind: "new" })).toBe("s13quat");
    expect(allowanceMethod("udz_building", { sbc: false, udzKind: "improvement" })).toBe("s13quat_improvement");
    const imp = a({ cost: 100000, method: "s13quat_improvement" });
    expect(assetYear(imp, 2, fy27).allowance).toBe(20000);
    expect(assetYear(imp, 2, companyYearEnding(2, 2032)).allowance).toBe(0); // 5 years done
    const low = a({ cost: 100000, method: "s13quat_lowcost_new" });
    expect(assetYear(low, 2, fy27).allowance).toBe(25000);
    expect(assetYear(low, 2, companyYearEnding(2, 2028)).allowance).toBe(13000);
    expect(assetYear(low, 2, companyYearEnding(2, 2033)).allowance).toBe(10000);
    expect(assetYear(a({ cost: 100000, method: "s13quat_lowcost_improvement" }), 2, companyYearEnding(2, 2030)).allowance).toBe(25000);
  });
  it("bought from a developer: the rate applies to 55% of the price", () => {
    const dev = a({ cost: 1_000_000, method: "s13quat", cost_share: 0.55 });
    expect(assetYear(dev, 2, fy27).allowance).toBe(110000);
    expect(assetYear(dev, 2, companyYearEnding(2, 2028)).allowance).toBe(44000);
  });
});
