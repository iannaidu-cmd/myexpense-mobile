import { EMPTY_TURNOVER_ANSWERS, sezResult, turnoverResult, type TurnoverAnswers } from "@/lib/companyChecks";
import { companyTaxFor } from "@/lib/companyFigures";
import { turnoverTaxEstimate } from "@/lib/companyTax";

const pass: TurnoverAnswers = {
  sales_under_limit: true,
  shareholders_all_people: true,
  holds_unlisted_shares: false,
  over_20pct_investment_professional: false,
  personal_service_provider: false,
  pbo_or_club: false,
};

describe("turnoverResult", () => {
  it("may qualify when every answer passes with a February year end", () => {
    expect(turnoverResult(pass, 2, 900_000).status).toBe("may_qualify");
  });
  it("is not open to a June year end, whatever the answers", () => {
    const r = turnoverResult(pass, 6, 0);
    expect(r.status).toBe("does_not_qualify");
    expect(r.status === "does_not_qualify" && r.reason).toContain("June");
  });
  it("uses the income records for the R2.3 million limit", () => {
    expect(turnoverResult(pass, 2, 2_300_001).status).toBe("does_not_qualify");
    expect(turnoverResult(pass, 2, 2_300_000).status).toBe("may_qualify");
  });
  it.each([
    ["shareholders_all_people", false],
    ["holds_unlisted_shares", true],
    ["over_20pct_investment_professional", true],
    ["personal_service_provider", true],
    ["pbo_or_club", true],
    ["sales_under_limit", false],
  ] as const)("%s = %s rules it out", (k, v) => {
    expect(turnoverResult({ ...pass, [k]: v }, 2, 0).status).toBe("does_not_qualify");
  });
  it("is not answered while questions are open", () => {
    expect(turnoverResult(EMPTY_TURNOVER_ANSWERS, 2, 0).status).toBe("not_answered");
  });
});

describe("sezResult", () => {
  it("needs a check in an approved zone with allowed work", () => {
    expect(sezResult({ zone: "Coega", work_allowed: true }).status).toBe("check_needed");
  });
  it("does not apply outside the zones or for excluded work", () => {
    expect(sezResult({ zone: "none", work_allowed: null }).status).toBe("does_not_apply");
    expect(sezResult({ zone: "Coega", work_allowed: false }).status).toBe("does_not_apply");
  });
  it("is not answered with no answers", () => {
    expect(sezResult(null).status).toBe("not_answered");
    expect(sezResult({ zone: "Coega", work_allowed: null }).status).toBe("not_answered");
  });
});

describe("companyTaxFor on turnover tax", () => {
  const company = {
    owners_all_people: true,
    owners_hold_other_shares: false,
    investment_or_personal_services_over_20pct: false,
    assessed_loss: 50_000,
  };
  it("uses turnover tax on sales once registered", () => {
    const r = companyTaxFor({ income: 1_000_000, deductions: 600_000 }, { ...company, turnover_tax_registered: true }, 0, "2027-02-28");
    expect(r.onTurnoverTax).toBe(true);
    expect(r.tax).toBe(turnoverTaxEstimate(1_000_000));
  });
  it("falls back to income tax when sales are over R2.3 million", () => {
    const reg = companyTaxFor({ income: 2_500_000, deductions: 600_000 }, { ...company, turnover_tax_registered: true }, 0, "2027-02-28");
    const not = companyTaxFor({ income: 2_500_000, deductions: 600_000 }, company, 0, "2027-02-28");
    expect(reg.onTurnoverTax).toBe(false);
    expect(reg.tax).toBe(not.tax);
  });
  it("is unchanged for a company not registered", () => {
    const r = companyTaxFor({ income: 1_000_000, deductions: 600_000 }, company, 0, "2027-02-28");
    expect(r.onTurnoverTax).toBe(false);
    expect(r.taxableIncome).toBe(350_000);
  });
});

describe("turnover tax: assets sold over three years", () => {
  const { turnoverResult: tr } = jest.requireActual("@/lib/companyChecks");
  const ok = {
    sales_under_limit: true, shareholders_all_people: true, holds_unlisted_shares: false,
    over_20pct_investment_professional: false, personal_service_provider: false, pbo_or_club: false,
  };
  it("stops a company whose recorded sales pass R1.5 million", () => {
    expect(tr(ok, 2, 0, 1_500_000).status).not.toBe("does_not_qualify");
    expect(tr(ok, 2, 0, 1_500_001).status).toBe("does_not_qualify");
  });
  it("still needs a February year-end until the 2026 bill is law", () => {
    expect(tr(ok, 6, 0).status).toBe("does_not_qualify");
  });
});
