import {
  FOREIGN_DIVIDENDS_SOURCE,
  FOREIGN_INTEREST_SOURCE,
  LOCAL_DIVIDENDS_SOURCE,
  foreignTaxCredit,
  investmentFigures,
  investmentNote,
} from "@/lib/investmentIncome";
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import { classifyIncome } from "@/lib/itr12Summary";

const base: TaxLiabilityInput = {
  taxYear: "2026/27",
  businessTaxableIncome: 0,
  otherTaxableIncome: 0,
  dateOfBirth: "1985-06-01",
  retirementAnnuityContributions: 0,
  medicalAidDependants: 0,
  donationsYtd: 0,
  taxAlreadyPaid: 0,
  retirementSeveranceLumpSum: 0,
  priorRetirementSeveranceLumpSums: 0,
};

describe("investmentFigures", () => {
  it("splits local and overseas dividends and overseas interest", () => {
    const f = investmentFigures([
      { amount: 9000, source: LOCAL_DIVIDENDS_SOURCE },
      { amount: 4500, source: FOREIGN_DIVIDENDS_SOURCE, foreign_tax_paid: 675 },
      { amount: 1000, source: FOREIGN_INTEREST_SOURCE, foreign_tax_paid: 100 },
      { amount: 500, source: "OMDIVIDEND 439723" },
      { amount: 2000, source: "Interest Received" },
    ]);
    expect(f.localDividends).toBe(9500);
    expect(f.foreignDividends).toBe(4500);
    expect(f.foreignDividendsExempt).toBe(2500);
    expect(f.exemptDividends).toBe(12000);
    expect(f.foreignInterest).toBe(1000);
    expect(f.foreignTaxable).toBe(3000);
    expect(f.foreignTaxPaid).toBe(775);
    // Only the taxed 20/45 of the dividend tax counts.
    expect(f.foreignTaxCountable).toBe(400);
  });

  it("is all zero with no investment income", () => {
    const f = investmentFigures([{ amount: 5000, source: "Consulting" }]);
    expect(f.exemptDividends).toBe(0);
    expect(f.foreignTaxable).toBe(0);
    expect(investmentNote(f, String)).toBeNull();
  });

  it("keeps overseas interest out of business turnover", () => {
    expect(classifyIncome({ source: FOREIGN_INTEREST_SOURCE })).toBe("otherSection");
    expect(classifyIncome({ source: FOREIGN_DIVIDENDS_SOURCE })).toBe("otherSection");
  });
});

describe("foreignTaxCredit", () => {
  it("is capped at the SA tax on the overseas income", () => {
    expect(foreignTaxCredit({ countable: 5000, foreignTaxable: 10000, taxableIncome: 100000, normalTax: 8000 })).toBe(800);
    expect(foreignTaxCredit({ countable: 300, foreignTaxable: 10000, taxableIncome: 100000, normalTax: 8000 })).toBe(300);
    expect(foreignTaxCredit({ countable: 300, foreignTaxable: 0, taxableIncome: 100000, normalTax: 8000 })).toBe(0);
  });
});

describe("calculateTaxLiability with dividends", () => {
  it("leaves the result unchanged when the new inputs are omitted", () => {
    const a = calculateTaxLiability({ ...base, businessTaxableIncome: 400000 });
    const b = calculateTaxLiability({ ...base, businessTaxableIncome: 400000, exemptDividends: 0, foreignTaxPaid: 0 });
    expect(b.finalLiability).toBe(a.finalLiability);
    expect(a.dividendsExempt).toBe(0);
    expect(a.foreignTaxCredit).toBe(0);
  });

  it("takes tax-free dividends off income and overseas tax off the tax", () => {
    const without = calculateTaxLiability({ ...base, businessTaxableIncome: 412000 });
    const withDivs = calculateTaxLiability({
      ...base,
      businessTaxableIncome: 412000,
      exemptDividends: 12000,
      foreignTaxableIncome: 3000,
      foreignTaxPaid: 400,
    });
    expect(withDivs.dividendsExempt).toBe(12000);
    expect(withDivs.taxableIncome).toBe(without.taxableIncome - 12000);
    expect(withDivs.foreignTaxCredit).toBeGreaterThan(0);
    expect(withDivs.foreignTaxCredit).toBeLessThanOrEqual(400);
    expect(withDivs.taxAfterCredits).toBe(Math.max(0, withDivs.taxAfterRebates - withDivs.medicalCreditApplied - withDivs.foreignTaxCredit));
  });

  it("never takes off more dividends than the income", () => {
    const r = calculateTaxLiability({ ...base, businessTaxableIncome: 5000, exemptDividends: 9000 });
    expect(r.dividendsExempt).toBe(5000);
    expect(r.taxableIncome).toBe(0);
  });
});
