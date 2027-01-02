// Phase 2 extra: the interest exemption (s10(1)(i)).
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import { INTEREST_EXEMPTION_FROM_65, INTEREST_EXEMPTION_UNDER_65, interestExemption } from "@/lib/taxRules";

jest.mock("@/lib/supabase", () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { phase2LocalInterest } from "@/services/taxLiabilityService";

const base = (o: Partial<TaxLiabilityInput> = {}): TaxLiabilityInput => ({
  taxYear: "2026/27",
  businessTaxableIncome: 300_000,
  otherTaxableIncome: 0,
  dateOfBirth: null,
  retirementAnnuityContributions: 0,
  medicalAidDependants: 0,
  donationsYtd: 0,
  taxAlreadyPaid: 0,
  retirementSeveranceLumpSum: 0,
  priorRetirementSeveranceLumpSums: 0,
  ...o,
});

describe("interestExemption", () => {
  it("is the interest up to the yearly amount for age", () => {
    expect(interestExemption(10_000, 40)).toBe(10_000);
    expect(interestExemption(50_000, 40)).toBe(INTEREST_EXEMPTION_UNDER_65);
    expect(interestExemption(50_000, 65)).toBe(INTEREST_EXEMPTION_FROM_65);
    expect(interestExemption(50_000, null)).toBe(INTEREST_EXEMPTION_UNDER_65);
    expect(interestExemption(-5, 40)).toBe(0);
  });
});

describe("estimate", () => {
  it("changes nothing without interest", () => {
    const r = calculateTaxLiability(base());
    expect(r.interestExempt).toBe(0);
    expect(r.taxableIncome).toBe(300_000);
  });

  it("takes the tax-free part of interest off income", () => {
    const r = calculateTaxLiability(base({ localInterest: 30_000 }));
    expect(r.interestExempt).toBe(INTEREST_EXEMPTION_UNDER_65);
    expect(r.taxableIncome).toBe(300_000 - INTEREST_EXEMPTION_UNDER_65);
  });

  it("uses the higher amount from 65 (age on the last day of the tax year)", () => {
    const r = calculateTaxLiability(base({ localInterest: 40_000, dateOfBirth: "1962-02-28" }));
    expect(r.interestExempt).toBe(INTEREST_EXEMPTION_FROM_65);
  });
});

describe("phase2LocalInterest", () => {
  const p2 = { opening: 0, closing: 0, stockChange: 0, remuneration: 0, interest: 5_000, otherSection: 5_000 };

  it("adds recorded interest and the interest part of other income", () => {
    expect(phase2LocalInterest(p2, 8_000, 20_000)).toBe(13_000);
  });

  it("never counts more typed interest than the other income figure", () => {
    expect(phase2LocalInterest(p2, 50_000, 20_000)).toBe(25_000);
  });

  it("is left out without the Phase 2 figures", () => {
    expect(phase2LocalInterest({ opening: 0, closing: 0, stockChange: 0 }, 8_000, 20_000)).toBeUndefined();
  });
});
