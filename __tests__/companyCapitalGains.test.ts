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

import { countsForTurnover, turnoverCapitalReceipts } from "@/lib/capitalGains";
import { buildTt03, turnoverYear } from "@/lib/tt03";

describe("turnover tax and things sold", () => {
  it("counts half of business items, never shares or crypto", () => {
    const sold = [
      sale({ id: "a", kind: "business_asset", proceeds: 40000 }),
      sale({ id: "b", kind: "property", proceeds: 100000 }),
      sale({ id: "c", kind: "shares", proceeds: 50000 }),
      sale({ id: "d", kind: "crypto", proceeds: 10000 }),
    ];
    expect(turnoverCapitalReceipts(sold, true)).toBe(70000);
    // A person: only things from the business.
    expect(turnoverCapitalReceipts(sold, false)).toBe(20000);
    expect(countsForTurnover({ kind: "shares" }, true)).toBe(false);
  });

  it("adds it to a company's turnover, and taxes shares normally", () => {
    const company = { sbc_answers: null, assessed_loss: 0, turnover_tax_registered: true } as any;
    const base = companyTaxFor({ income: 700000, deductions: 0 }, company, 0, "2027-02-28");
    const withAssets = companyTaxFor({ income: 700000, deductions: 0, turnoverCapital: 100000 }, company, 0, "2027-02-28");
    expect(withAssets.onTurnoverTax).toBe(true);
    expect(withAssets.taxableIncome).toBe(800000);
    expect(withAssets.tax).toBeGreaterThan(base.tax);
    const withShares = companyTaxFor({ income: 700000, deductions: 0, financialGain: 40000 }, company, 0, "2027-02-28");
    expect(withShares.tax).toBeGreaterThan(base.tax);
    expect(withShares.basis).toMatch(/shares or crypto/);
  });

  it("fills the TT03 line for a person", () => {
    const year = turnoverYear("2026/27", { sales: 300000, professional: 0, professionalShare: 0, untagged: 0 }, [], 20000);
    expect(year.taxableTurnover).toBe(320000);
    const w = buildTt03({ year, name: null, taxNumber: null, inPartnership: false, otherTaxableIncome: false });
    const line = w.calculation.find((l) => l.label === "Add: 50% of sale of business assets");
    expect(line?.value).toEqual({ kind: "rands", value: 20000 });
    expect(w.calculation.find((l) => l.label === "Taxable turnover")?.value).toEqual({ kind: "rands", value: 320000 });
  });
});
