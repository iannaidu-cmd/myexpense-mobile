import { BUSINESS_BREAKS, PERSONAL_BREAKS, bigRand, breakGroups, taxBreakDetail, type TaxBreakId } from "@/lib/taxBreaks";
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import {
  CGT_ANNUAL_EXCLUSION,
  CGT_PRIMARY_RESIDENCE_EXCLUSION,
  DONATIONS_TAX_PERSON_EXEMPTION,
  ESTATE_DUTY_ABATEMENT,
  TFSA_ANNUAL_CAP,
} from "@/lib/taxRules";
import {
  EMPTY_PERSONAL_TURNOVER_ANSWERS,
  personalTurnoverResult,
  salesSummary,
  turnoverComparison,
  turnoverStatusLabel,
  type PersonalTurnoverAnswers,
} from "@/lib/turnoverPersonal";

const DETAIL_IDS = [...BUSINESS_BREAKS, ...PERSONAL_BREAKS]
  .map((r) => r.id)
  .filter((id): id is Exclude<TaxBreakId, "turnover"> => id !== "turnover");

describe("F1 tax breaks list", () => {
  it("puts business first for the self-employed and personal first for employees", () => {
    expect(breakGroups("self_employed").map((g) => g.title)).toEqual(["For your business", "For you personally"]);
    expect(breakGroups("employer").map((g) => g.title)).toEqual(["For your business", "For you personally"]);
    expect(breakGroups("employee").map((g) => g.title)).toEqual(["For you personally", "For your business"]);
  });

  it("never uses the heart icon", () => {
    for (const r of [...BUSINESS_BREAKS, ...PERSONAL_BREAKS]) expect(r.icon).not.toMatch(/heart/);
  });
});

describe("F4 to F11 detail cards", () => {
  it.each(DETAIL_IDS)("%s has complete plain text and a SARS link", (id) => {
    for (const ctx of [{}, { hasHomeOffice: true }]) {
      const d = taxBreakDetail(id, ctx);
      const text = [d.title, ...d.points, ...d.figures.flatMap((f) => [f.label, f.value, f.sub ?? ""]), d.source].join(" ");
      expect(text).not.toMatch(/undefined|NaN|null/);
      expect(text).not.toMatch(/\u2014/); // no em dashes in copy
      expect(text).not.toMatch(/[Ss]ection \d|s\d+[A-Z]?\(/); // no section numbers on screen
      expect(d.url).toMatch(/^https:\/\/www\.sars\.gov\.za\//);
      expect(d.checked).toBeTruthy();
    }
  });

  it("formats amounts", () => {
    expect(bigRand(50_000)).toBe("R 50 000");
    expect(bigRand(3_000_000)).toBe("R 3 million");
    expect(bigRand(3_500_000)).toBe("R 3.5 million");
    expect(bigRand(1_250_000)).toBe("R 1.25 million");
  });

  it("shows the amounts from the named SARS constants", () => {
    const has = (id: Exclude<TaxBreakId, "turnover">, n: number) => {
      expect(taxBreakDetail(id).figures.map((f) => f.value)).toContain(bigRand(n));
    };
    has("tax_free_savings", TFSA_ANNUAL_CAP);
    has("selling_home", CGT_PRIMARY_RESIDENCE_EXCLUSION);
    has("selling_home", CGT_ANNUAL_EXCLUSION);
    has("gifts", DONATIONS_TAX_PERSON_EXEMPTION);
    has("estate", ESTATE_DUTY_ABATEMENT);
  });

  it("warns about the home office part only when there is a home office", () => {
    const say = (h: boolean) => taxBreakDetail("selling_home", { hasHomeOffice: h }).points.join(" ");
    expect(say(true)).toMatch(/office/);
    expect(say(false)).not.toMatch(/office/);
  });
});

const ALL_NO: PersonalTurnoverAnswers = {
  sales_under_limit: true,
  professional_over_20: false,
  unlisted_shares: false,
  labour_broker_no_certificate: false,
  registered_before: false,
  in_partnership: false,
  partners_all_people: null,
  only_partnership: null,
  assets_sold_over_limit: false,
};

describe("F2 personal turnover tax check", () => {
  it("may qualify when every answer passes", () => {
    expect(personalTurnoverResult(ALL_NO, 800_000).status).toBe("may_qualify");
  });

  it("is not finished until every question is answered", () => {
    expect(personalTurnoverResult(EMPTY_PERSONAL_TURNOVER_ANSWERS, 0).status).toBe("not_answered");
    expect(personalTurnoverResult({ ...ALL_NO, in_partnership: true }, 0).status).toBe("not_answered");
  });

  it.each<[Partial<PersonalTurnoverAnswers>, number]>([
    [{ sales_under_limit: false }, 0],
    [{}, 2_300_001],
    [{ professional_over_20: true }, 0],
    [{ unlisted_shares: true }, 0],
    [{ labour_broker_no_certificate: true }, 0],
    [{ registered_before: true }, 0],
    [{ in_partnership: true, partners_all_people: false, only_partnership: true }, 0],
    [{ in_partnership: true, partners_all_people: true, only_partnership: false }, 0],
    [{ assets_sold_over_limit: true }, 0],
  ])("does not qualify for %j with sales %d", (change, sales) => {
    const r = personalTurnoverResult({ ...ALL_NO, ...change }, sales);
    expect(r.status).toBe("does_not_qualify");
  });

  it("shows a status on the list", () => {
    expect(turnoverStatusLabel(null, null, 0)).toBe("Not checked yet");
    expect(turnoverStatusLabel(ALL_NO, null, 100)).toBe("May qualify");
    expect(turnoverStatusLabel({ ...ALL_NO, registered_before: true }, null, 100)).toBe("Does not qualify");
    expect(turnoverStatusLabel(null, "2026-03-01", 0)).toBe("Registered");
  });

  it("counts only business income as sales, without VAT", () => {
    const s = salesSummary([
      { amount: 115_000, vat_amount: 15_000, source: "Consulting", professional_service: true },
      { amount: 50_000, source: "Other", professional_service: false },
      { amount: 20_000, source: "Other" },
      { amount: 300_000, source: "Income of Employment (Salary / Wage)" },
      { amount: 9_000, source: "Interest Received" },
    ]);
    expect(s.sales).toBe(170_000);
    expect(s.professional).toBe(100_000);
    expect(s.professionalShare).toBeCloseTo(100_000 / 170_000);
    expect(s.untagged).toBe(1);
  });
});

describe("F2 comparison", () => {
  const base: TaxLiabilityInput = {
    taxYear: "2026/27",
    businessTaxableIncome: 0,
    otherTaxableIncome: 0,
    dateOfBirth: null,
    retirementAnnuityContributions: 0,
    medicalAidDependants: 0,
    donationsYtd: 0,
    taxAlreadyPaid: 0,
    retirementSeveranceLumpSum: 0,
    priorRetirementSeveranceLumpSums: 0,
  };

  it("uses turnover tax on sales and the normal estimate on profit", () => {
    const input = { ...base, businessTaxableIncome: 820_000 - 300_000 };
    const c = turnoverComparison(input, 820_000, 300_000);
    expect(c.turnoverTax).toBe(2_200); // 1% of the part above R600 000
    expect(c.otherIncomeTax).toBe(0);
    expect(c.withTurnover).toBe(2_200);
    expect(c.withNormal).toBe(calculateTaxLiability(input).taxAfterCredits);
  });

  it("keeps normal tax on other income when on turnover tax", () => {
    const input = { ...base, businessTaxableIncome: 400_000 - 100_000, otherTaxableIncome: 250_000 };
    const c = turnoverComparison(input, 400_000, 100_000);
    expect(c.turnoverTax).toBe(0);
    expect(c.otherIncomeTax).toBe(calculateTaxLiability({ ...base, otherTaxableIncome: 250_000 }).taxAfterCredits);
  });

  it("adds a business loss back, since expenses don't count on turnover tax", () => {
    const input = { ...base, businessTaxableIncome: 200_000, otherTaxableIncome: 0 };
    // Salary in businessTaxableIncome R250 000, business loss R50 000.
    const c = turnoverComparison(input, 100_000, 150_000);
    expect(c.otherIncomeTax).toBe(calculateTaxLiability({ ...base, businessTaxableIncome: 250_000 }).taxAfterCredits);
  });

  it("has no turnover figure above the limit", () => {
    const c = turnoverComparison({ ...base, businessTaxableIncome: 2_000_000 }, 2_400_000, 400_000);
    expect(c.turnoverTax).toBeNull();
    expect(c.withTurnover).toBeNull();
  });
});
