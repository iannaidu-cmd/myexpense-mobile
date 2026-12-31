// Phase 2, F12: new business costs for people, bad debts and the loss from
// last year.
import {
  BAD_DEBTS_CATEGORY,
  CATEGORIES,
  COMPANY_CATEGORIES,
  STAFF_COSTS_CATEGORY,
  STOCK_CATEGORY,
  categoriesForWorkspace,
} from "@/constants/categories";
import { badDebtAmountError, badDebtChoices, badDebtVat, incomeName, writtenOffByIncome } from "@/lib/badDebts";
import { buildExpenditure, buildIncome, businessResult, itr12FieldFor, sarsFieldFor } from "@/lib/itr12Summary";
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import { validateCategory } from "@/lib/validation";

const labels = (list: { label: string }[]) => list.map((c) => c.label);

describe("category lists", () => {
  it("is unchanged without the flag", () => {
    expect(categoriesForWorkspace(false)).toBe(CATEGORIES);
    expect(categoriesForWorkspace(false, false)).toBe(CATEGORIES);
    expect(labels(CATEGORIES)).not.toContain(STAFF_COSTS_CATEGORY);
  });

  it("adds the three costs before Medical with the flag", () => {
    const l = labels(categoriesForWorkspace(false, true));
    const at = l.indexOf("Medical");
    expect(l.slice(at - 3, at)).toEqual([STAFF_COSTS_CATEGORY, STOCK_CATEGORY, BAD_DEBTS_CATEGORY]);
    expect(l).toHaveLength(CATEGORIES.length + 3);
  });

  it("can leave Bad debts out (receipts, editing other costs)", () => {
    const l = labels(categoriesForWorkspace(false, true, { badDebts: false }));
    expect(l).toContain(STAFF_COSTS_CATEGORY);
    expect(l).not.toContain(BAD_DEBTS_CATEGORY);
  });

  it("keeps the company list as it is", () => {
    expect(categoriesForWorkspace(true, true)).toBe(COMPANY_CATEGORIES);
  });

  it("accepts the new labels when saving", () => {
    for (const c of [STAFF_COSTS_CATEGORY, STOCK_CATEGORY, BAD_DEBTS_CATEGORY]) expect(validateCategory(c)).toBeNull();
  });
});

describe("ITR12 fields", () => {
  const exp = (category: string, amount: number) => ({ category, amount, is_deductible: true });

  it("puts staff costs in Salaries and Wages and bad debts in Bad Debts", () => {
    expect(sarsFieldFor({ category: STAFF_COSTS_CATEGORY })).toBe("Salaries and Wages");
    expect(sarsFieldFor({ category: BAD_DEBTS_CATEGORY })).toBe("Bad Debts");
    expect(itr12FieldFor({ category: STOCK_CATEGORY })).toBe("Cost of Sales");
  });

  it("takes stock off turnover as Cost of Sales, not expenditure", () => {
    const e = buildExpenditure([exp(STOCK_CATEGORY, 40_000), exp(STAFF_COSTS_CATEGORY, 30_000), exp(BAD_DEBTS_CATEGORY, 5_000)], false);
    expect(e.costOfSales).toEqual({ amount: 40_000, count: 1 });
    expect(e.rows.map((r) => r.field)).toEqual(["Bad Debts", "Salaries and Wages"]);
    expect(e.totalRands).toBe(35_000);
    const r = businessResult(buildIncome([{ amount: 200_000, source: "Client", category: null }]), e);
    expect(r.costOfSalesRands).toBe(40_000);
    expect(r.grossProfitRands).toBe(160_000);
    expect(r.accountingRands).toBe(125_000);
  });

  it("gives a gross loss when stock is more than turnover", () => {
    const e = buildExpenditure([exp(STOCK_CATEGORY, 60_000)], false);
    const r = businessResult(buildIncome([{ amount: 50_000, source: "Client", category: null }]), e);
    expect(r.grossProfitRands).toBe(-10_000);
  });

  it("is unchanged for someone with no stock", () => {
    const e = buildExpenditure([exp("Rent", 12_000)], false);
    const r = businessResult(buildIncome([{ amount: 100_000, source: "Client", category: null }]), e);
    expect(r.costOfSalesRands).toBe(0);
    expect(r.grossProfitRands).toBe(100_000);
  });
});

describe("bad debts", () => {
  const inv = (id: string, amount: number, extra: Partial<Parameters<typeof badDebtChoices>[0][number]> = {}) => ({
    id, amount, vat_amount: 0, description: `Invoice ${id}`, source: "Client", category: null, date: `2026-0${id}-01`, ...extra,
  });

  it("lists only business income with something still open, newest first", () => {
    const list = badDebtChoices(
      [
        inv("1", 10_000),
        inv("2", 5_000),
        inv("3", 8_000, { source: "Salary (IRP5)" }),
        inv("4", 3_000, { recoupment_vehicle_id: "v1" }),
      ],
      [{ bad_debt_income_id: "2", amount: 5_000 }, { bad_debt_income_id: "1", amount: 2_500 }],
    );
    expect(list.map((c) => [c.income.id, c.open])).toEqual([["1", 7_500]]);
  });

  it("adds up earlier write-offs", () => {
    const m = writtenOffByIncome([
      { bad_debt_income_id: "a", amount: 100 },
      { bad_debt_income_id: "a", amount: "50.5" },
      { bad_debt_income_id: null, amount: 999 },
    ]);
    expect(m.get("a")).toBe(150.5);
    expect(m.size).toBe(1);
  });

  it("only allows amounts already recorded as income", () => {
    const [c] = badDebtChoices([inv("1", 14_500)], []);
    expect(badDebtAmountError(14_500, c)).toBeNull();
    expect(badDebtAmountError(14_500.01, c)).toMatch(/more than the income/);
    expect(badDebtAmountError(0, c)).toMatch(/Enter the amount/);
    expect(badDebtAmountError(100, null)).toMatch(/Pick the payment/);
  });

  it("keeps the VAT share of the written-off part", () => {
    expect(badDebtVat({ amount: 11_500, vat_amount: 1_500 }, 11_500)).toBe(1_500);
    expect(badDebtVat({ amount: 11_500, vat_amount: 1_500 }, 5_750)).toBe(750);
    expect(badDebtVat({ amount: 5_000, vat_amount: 0 }, 5_000)).toBe(0);
  });

  it("names the income by its description, then its source", () => {
    expect(incomeName({ description: "Invoice 214", source: "Dlamini Events" })).toBe("Invoice 214");
    expect(incomeName({ description: "  ", source: "Dlamini Events" })).toBe("Dlamini Events");
  });
});

describe("loss from last year", () => {
  const base = (o: Partial<TaxLiabilityInput> = {}): TaxLiabilityInput => ({
    taxYear: "2026/27",
    businessTaxableIncome: 300_000,
    otherTaxableIncome: 100_000,
    dateOfBirth: null,
    retirementAnnuityContributions: 0,
    medicalAidDependants: 0,
    donationsYtd: 0,
    taxAlreadyPaid: 0,
    retirementSeveranceLumpSum: 0,
    priorRetirementSeveranceLumpSums: 0,
    ...o,
  });

  it("changes nothing when there is no loss", () => {
    const a = calculateTaxLiability(base());
    expect(a.assessedLossUsed).toBe(0);
    expect(a.assessedLossLeft).toBe(0);
    expect(a.taxableIncome).toBe(400_000);
  });

  it("lowers the income SARS taxes, salary included", () => {
    const withLoss = calculateTaxLiability(base({ assessedLossBroughtForward: 42_000 }));
    const same = calculateTaxLiability(base({ businessTaxableIncome: 258_000 }));
    expect(withLoss.assessedLossUsed).toBe(42_000);
    expect(withLoss.taxableIncome).toBe(358_000);
    expect(withLoss.finalLiability).toBe(same.finalLiability);
  });

  it("carries what is left to next year", () => {
    const r = calculateTaxLiability(base({ assessedLossBroughtForward: 450_000 }));
    expect(r.assessedLossUsed).toBe(400_000);
    expect(r.assessedLossLeft).toBe(50_000);
    expect(r.taxableIncome).toBe(0);
  });

  it("comes off before the retirement limit is worked out", () => {
    const r = calculateTaxLiability(base({ assessedLossBroughtForward: 200_000, retirementAnnuityContributions: 100_000 }));
    // 27.5% of the 200 000 left after the loss.
    expect(r.retirementAnnuityDeductible).toBe(55_000);
    expect(r.taxableIncome).toBe(145_000);
  });
});
