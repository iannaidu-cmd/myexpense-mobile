import {
  COMPANY_TAX_RATE,
  companyTaxEstimate,
  digitsOnly,
  formatCompanyRegNumber,
  isCompanyRegNumber,
  isCompanyTaxNumber,
  isVatNumber,
  sbcResult,
  turnoverTaxEstimate,
} from "@/lib/companyTax";
import { companyPlanFrom, findPackage, planForStaffBand, planIncludes } from "@/lib/companyPlans";
import { SBC_BRACKETS, computeGrossTax } from "@/lib/taxRules";

const yes = { owners_all_people: true, owners_hold_other_shares: false, investment_or_personal_services_over_20pct: false };

describe("sbcResult", () => {
  it("may qualify with the right answers and income under R20 million", () => {
    expect(sbcResult(yes, 1_000_000)).toEqual({ status: "may_qualify" });
  });
  it("fails on each answer, with a reason", () => {
    expect(sbcResult({ ...yes, owners_all_people: false }, 0).status).toBe("does_not_qualify");
    expect(sbcResult({ ...yes, owners_hold_other_shares: true }, 0).status).toBe("does_not_qualify");
    expect(sbcResult({ ...yes, investment_or_personal_services_over_20pct: true }, 0).status).toBe("does_not_qualify");
  });
  it("fails over R20 million from the income records", () => {
    const r = sbcResult(yes, 20_000_001);
    expect(r.status).toBe("does_not_qualify");
  });
  it("is not answered when skipped, unless an answer already rules it out", () => {
    const skipped = { owners_all_people: null, owners_hold_other_shares: null, investment_or_personal_services_over_20pct: null };
    expect(sbcResult(skipped, 0).status).toBe("not_answered");
    expect(sbcResult({ ...skipped, owners_all_people: false }, 0).status).toBe("does_not_qualify");
  });
});

describe("companyTaxEstimate", () => {
  it("uses the SBC table only when it may qualify", () => {
    expect(companyTaxEstimate(400_000, { status: "may_qualify" })).toBe(computeGrossTax(400_000, SBC_BRACKETS));
    expect(companyTaxEstimate(400_000, { status: "not_answered" })).toBe(400_000 * COMPANY_TAX_RATE);
    expect(companyTaxEstimate(400_000, { status: "does_not_qualify", reason: "" })).toBe(108_000);
  });
  it("is nil on a loss", () => {
    expect(companyTaxEstimate(-5, { status: "may_qualify" })).toBe(0);
  });
  it("is nil on the SBC table up to the 0% band", () => {
    expect(companyTaxEstimate(SBC_BRACKETS[0].limit, { status: "may_qualify" })).toBe(0);
  });
});

describe("number formats", () => {
  it("checks CIPC registration numbers", () => {
    expect(isCompanyRegNumber("2024/123456/07")).toBe(true);
    expect(isCompanyRegNumber("2024/12345")).toBe(false);
  });
  it("checks company tax and VAT numbers", () => {
    expect(isCompanyTaxNumber("9012 345 678")).toBe(true);
    expect(isCompanyTaxNumber("0123456789")).toBe(false);
    expect(isVatNumber("4123 456 789")).toBe(true);
    expect(isVatNumber("9123456789")).toBe(false);
  });
  it("adds the slashes to a registration number as it is typed", () => {
    expect(formatCompanyRegNumber("2026")).toBe("2026");
    expect(formatCompanyRegNumber("20261")).toBe("2026/1");
    expect(formatCompanyRegNumber("2026140774")).toBe("2026/140774");
    expect(formatCompanyRegNumber("202614077407")).toBe("2026/140774/07");
    expect(isCompanyRegNumber(formatCompanyRegNumber("202614077407"))).toBe(true);
  });
  it("backspacing over a slash removes it with nothing stuck", () => {
    // "2026/1" with the 1 deleted leaves "2026/", which formats back to "2026".
    expect(formatCompanyRegNumber("2026/")).toBe("2026");
    expect(formatCompanyRegNumber("2026/140774/")).toBe("2026/140774");
  });
  it("keeps a pasted or saved number in shape, and stops at 12 digits", () => {
    expect(formatCompanyRegNumber("2026/140774/07")).toBe("2026/140774/07");
    expect(formatCompanyRegNumber("2026 140774 07 99")).toBe("2026/140774/07");
  });
  it("tax and VAT numbers take digits only, at most 10", () => {
    expect(digitsOnly("9012 345 678")).toBe("9012345678");
    expect(digitsOnly("41234567890")).toBe("4123456789");
  });
});

describe("company plans", () => {
  const info = (ids: string[]) => ({ entitlements: { active: Object.fromEntries(ids.map((i) => [i, {}])) } }) as any;
  it("reads the highest plan from the store entitlements", () => {
    expect(companyPlanFrom(info([]))).toBeNull();
    expect(companyPlanFrom(info(["pro"]))).toBeNull();
    expect(companyPlanFrom(info(["company_starter", "company_growth"]))).toBe("growth");
  });
  it("orders plans", () => {
    expect(planIncludes("plus", "growth")).toBe(true);
    expect(planIncludes("starter", "growth")).toBe(false);
    expect(planIncludes(null, "starter")).toBe(false);
  });
  it("suggests the plan that fits the staff band", () => {
    expect(planForStaffBand("just_me")).toBe("starter");
    expect(planForStaffBand("2_3")).toBe("starter");
    expect(planForStaffBand("4_15")).toBe("growth");
    expect(planForStaffBand("16_50")).toBe("plus");
  });
  it("finds packages by plan and period", () => {
    const offering = { availablePackages: [{ identifier: "growth_annual" }] } as any;
    expect(findPackage(offering, "growth", "annual")).toEqual({ identifier: "growth_annual" });
    expect(findPackage(offering, "growth", "monthly")).toBeNull();
    expect(findPackage(null, "growth", "annual")).toBeNull();
  });
});

describe("turnoverTaxEstimate (SARS 2027 table)", () => {
  it("is nil up to R600 000", () => {
    expect(turnoverTaxEstimate(0)).toBe(0);
    expect(turnoverTaxEstimate(600_000)).toBe(0);
  });
  it("is 1% above R600 000 up to R950 000", () => {
    expect(turnoverTaxEstimate(800_000)).toBe(2_000);
    expect(turnoverTaxEstimate(950_000)).toBe(3_500);
  });
  it("is R3 500 plus 2% above R950 000 up to R1 400 000", () => {
    expect(turnoverTaxEstimate(1_400_000)).toBe(12_500);
  });
  it("is R12 500 plus 3% above R1 400 000", () => {
    expect(turnoverTaxEstimate(2_300_000)).toBe(39_500);
  });
  it("is not open above the R2.3 million limit", () => {
    expect(turnoverTaxEstimate(2_300_001)).toBeNull();
  });
});
