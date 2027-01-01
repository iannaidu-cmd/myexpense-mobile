import { capitalGainYear, countedGain, disposalError, disposalGain, type Disposal } from "@/lib/capitalGains";
import { calculateTaxLiability } from "@/lib/taxLiability";
import { CGT_ANNUAL_EXCLUSION, CGT_PRIMARY_RESIDENCE_EXCLUSION } from "@/lib/taxRules";

let n = 0;
const sale = (p: Partial<Disposal>): Disposal => ({
  id: String(++n), kind: "shares", description: "x", acquired_on: null, sold_on: "2026-06-01",
  proceeds: 0, base_cost: 0, selling_costs: 0, ...p,
});

describe("capital gains for a person", () => {
  it("takes base cost and selling costs off the price", () => {
    expect(disposalGain(sale({ proceeds: 200_000, base_cost: 120_000, selling_costs: 5_000 }))).toBe(75_000);
  });

  it("leaves out the main home exclusion, for a gain and a loss", () => {
    const home = sale({ kind: "main_home", proceeds: 5_000_000, base_cost: 1_000_000 });
    expect(countedGain(home)).toBe(4_000_000 - CGT_PRIMARY_RESIDENCE_EXCLUSION);
    expect(countedGain(sale({ kind: "main_home", proceeds: 1_000_000, base_cost: 1_500_000 }))).toBe(0);
  });

  it("takes the annual exclusion off the year's total, then 40%", () => {
    const y = capitalGainYear([sale({ proceeds: 250_000, base_cost: 100_000 })], "2026/27");
    expect(y.total).toBe(150_000);
    expect(y.annualExclusionUsed).toBe(CGT_ANNUAL_EXCLUSION);
    expect(y.netGain).toBe(150_000 - CGT_ANNUAL_EXCLUSION);
    expect(y.taxableCapitalGain).toBe((150_000 - CGT_ANNUAL_EXCLUSION) * 0.4);
  });

  it("taxes nothing when the year's total is under the exclusion", () => {
    const y = capitalGainYear([sale({ proceeds: 40_000, base_cost: 10_000 })], "2026/27");
    expect(y.taxableCapitalGain).toBe(0);
    expect(y.lossCarriedForward).toBe(0);
  });

  it("carries a loss to later years and uses it against a later gain", () => {
    const all = [
      sale({ sold_on: "2025-05-01", proceeds: 100_000, base_cost: 300_000 }), // 2025/26: -200k, -50k excl = -150k
      sale({ sold_on: "2026-07-01", proceeds: 400_000, base_cost: 100_000 }), // 2026/27: 300k - 50k = 250k
    ];
    const first = capitalGainYear(all, "2025/26");
    expect(first.lossCarriedForward).toBe(150_000);
    const second = capitalGainYear(all, "2026/27");
    expect(second.lossBroughtForward).toBe(150_000);
    expect(second.netGain).toBe(100_000);
    expect(second.taxableCapitalGain).toBe(40_000);
  });

  it("keeps a loss going through a year with no sales", () => {
    const all = [sale({ sold_on: "2024-05-01", proceeds: 0, base_cost: 150_000 })];
    expect(capitalGainYear(all, "2026/27").lossBroughtForward).toBe(100_000);
  });

  it("splits crypto from local for the ITR12 totals", () => {
    const y = capitalGainYear([
      sale({ kind: "crypto", proceeds: 30_000, base_cost: 10_000, selling_costs: 500 }),
      sale({ proceeds: 50_000, base_cost: 20_000 }),
    ], "2026/27");
    expect(y.crypto).toEqual({ proceeds: 30_000, baseCost: 10_500 });
    expect(y.local).toEqual({ proceeds: 50_000, baseCost: 20_000 });
  });

  it("checks the form", () => {
    const ok = { description: "Shares", sold_on: "2026-06-01", acquired_on: null, proceeds: "1", base_cost: "0" };
    expect(disposalError(ok)).toBeNull();
    expect(disposalError({ ...ok, description: " " })).toMatch(/what you sold/);
    expect(disposalError({ ...ok, acquired_on: "2026-07-01" })).toMatch(/before/);
    expect(disposalError({ ...ok, proceeds: "" })).toMatch(/sold it for/);
  });
});

describe("the tax estimate with a taxable capital gain", () => {
  const base = {
    taxYear: "2026/27", businessTaxableIncome: 300_000, otherTaxableIncome: 0, dateOfBirth: "1990-01-01",
    retirementAnnuityContributions: 0, medicalAidDependants: 0, donationsYtd: 0, taxAlreadyPaid: 0,
    retirementSeveranceLumpSum: 0, priorRetirementSeveranceLumpSums: 0,
  };

  it("adds the gain to taxable income", () => {
    const without = calculateTaxLiability(base);
    const withGain = calculateTaxLiability({ ...base, taxableCapitalGain: 40_000 });
    expect(withGain.taxableIncome - without.taxableIncome).toBe(40_000);
    expect(withGain.taxableCapitalGain).toBe(40_000);
  });

  it("keeps the gain out of the retirement cap", () => {
    const a = calculateTaxLiability({ ...base, retirementAnnuityContributions: 1_000_000 });
    const b = calculateTaxLiability({ ...base, retirementAnnuityContributions: 1_000_000, taxableCapitalGain: 200_000 });
    expect(b.retirementAnnuityCap).toBe(a.retirementAnnuityCap);
  });

  it("lets last year's loss come off the gain", () => {
    const r = calculateTaxLiability({ ...base, businessTaxableIncome: 0, assessedLossBroughtForward: 30_000, taxableCapitalGain: 40_000 });
    expect(r.assessedLossUsed).toBe(30_000);
    expect(r.taxableIncome).toBe(10_000);
  });
});
