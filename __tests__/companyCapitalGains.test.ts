import {
  COMPANY_DISPOSAL_KINDS,
  capitalGainYear,
  companyCapitalGainYear,
  companyDisposalYear,
  type Disposal,
} from "@/lib/capitalGains";
import { companyTaxFor } from "@/lib/companyFigures";

const sale = (over: Partial<Disposal>): Disposal => ({
  id: "d1", kind: "shares", description: "Shares", acquired_on: null, sold_on: "2026-08-10",
  proceeds: 300000, base_cost: 200000, selling_costs: 0, ...over,
});

describe("company capital gains", () => {
  it("taxes 80% with no yearly tax-free amount", () => {
    const y = companyCapitalGainYear([sale({})], 2, "2026/27");
    expect(y.annualExclusionUsed).toBe(0);
    expect(y.taxableCapitalGain).toBe(80000);
    // A person on the same sale: R50 000 off, then 40%.
    expect(capitalGainYear([sale({})], "2026/27").taxableCapitalGain).toBe(20000);
  });

  it("uses the company's own financial year", () => {
    // June year end: a sale on 10 Aug 2026 is in the year ending June 2027.
    expect(companyDisposalYear(6, sale({}))).toBe("2026/27");
    expect(companyDisposalYear(6, sale({ sold_on: "2026-05-31" }))).toBe("2025/26");
    const y = companyCapitalGainYear([sale({ sold_on: "2026-05-31" })], 6, "2026/27");
    expect(y.rows).toHaveLength(0);
    expect(y.taxableCapitalGain).toBe(0);
  });

  it("carries a loss forward to the next company year", () => {
    const all = [
      sale({ id: "a", sold_on: "2025-08-01", proceeds: 100000, base_cost: 160000 }),
      sale({ id: "b", sold_on: "2026-08-01", proceeds: 300000, base_cost: 200000 }),
    ];
    const y = companyCapitalGainYear(all, 2, "2026/27");
    expect(y.lossBroughtForward).toBe(60000);
    expect(y.taxableCapitalGain).toBe(32000);
  });

  it("has no main home for a company", () => {
    expect(COMPANY_DISPOSAL_KINDS.some((k) => k.value === "main_home")).toBe(false);
  });

  it("adds the taxable gain to company taxable income", () => {
    const company = { sbc_answers: null, assessed_loss: 0 } as any;
    const without = companyTaxFor({ income: 500000, deductions: 200000 }, company, 0, "2027-02-28");
    const withGain = companyTaxFor({ income: 500000, deductions: 200000, capitalGain: 80000 }, company, 0, "2027-02-28");
    expect(withGain.taxableIncome).toBe(without.taxableIncome + 80000);
    expect(withGain.tax).toBeGreaterThan(without.tax);
  });
});
