import { companyYearForLabel } from "@/lib/companyYear";
import { buildExpenditure } from "@/lib/itr12Summary";
import {
  PERSONAL_CLASS_ORDER,
  businessUseError,
  linkedExpenseIds,
  personalAssetTotals,
  personalAssetYear,
  withoutLinked,
  type PersonalAssetInput,
} from "@/lib/personalAssets";

// Personal tax year 1 Mar 2026 to 28 Feb 2027.
const year = companyYearForLabel(2, "2026/27");
const laptop = (p: Partial<PersonalAssetInput> = {}): PersonalAssetInput => ({
  cost: 24000,
  in_use_on: "2026-03-10",
  method: "wear_and_tear",
  useful_life_years: 3,
  sold_on: null,
  sold_for: null,
  business_use: 1,
  ...p,
});

describe("classes for a person", () => {
  it("leaves out the company-only classes", () => {
    expect(PERSONAL_CLASS_ORDER).not.toContain("small_business");
    expect(PERSONAL_CLASS_ORDER).not.toContain("sez_building");
    expect(PERSONAL_CLASS_ORDER).toContain("udz_building");
    expect(PERSONAL_CLASS_ORDER).toContain("low_value");
  });
});

describe("personal asset year", () => {
  it("wear and tear over the tax year ending in February, a full year from March", () => {
    expect(personalAssetYear(laptop(), year).allowance).toBe(8000);
  });

  it("claims only the work share", () => {
    expect(personalAssetYear(laptop({ business_use: 0.7 }), year).allowance).toBe(5600);
  });

  it("bought in December: part of the year", () => {
    // 3 months (Dec, Jan, Feb) of R8,000 a year.
    expect(personalAssetYear(laptop({ in_use_on: "2026-12-05" }), year).allowance).toBe(2000);
  });

  it("a low-value item is claimed in full", () => {
    expect(personalAssetYear(laptop({ cost: 5000, method: "full", useful_life_years: null }), year).allowance).toBe(5000);
  });

  it("sold for more than is left to claim: the work share of the gain counts as income", () => {
    const y = personalAssetYear(
      laptop({ in_use_on: "2025-03-01", sold_on: "2026-06-01", sold_for: 20000, business_use: 0.5 }),
      year,
    );
    // Tax value at the start: 24,000 - 8,000 = 16,000; recoupment 4,000, half of it.
    expect(y.allowance).toBe(0);
    expect(y.recoupment).toBe(2000);
  });
});

describe("totals and linked expenses", () => {
  it("adds allowances and losses, and recoupments separately", () => {
    const t = personalAssetTotals(
      [
        laptop(),
        laptop({ in_use_on: "2025-03-01", sold_on: "2026-06-01", sold_for: 10000 }), // loss 6,000
        laptop({ in_use_on: "2025-03-01", sold_on: "2026-06-01", sold_for: 20000 }), // recoupment 4,000
      ],
      year,
    );
    expect(t.allowances).toBe(14000);
    expect(t.recoupments).toBe(4000);
    expect(t.net).toBe(10000);
  });

  it("an expense claimed through an asset leaves the expense list", () => {
    const ids = linkedExpenseIds([{ expense_id: "e1" }, { expense_id: null }]);
    expect([...ids]).toEqual(["e1"]);
    expect(withoutLinked([{ id: "e1" }, { id: "e2" }], ids)).toEqual([{ id: "e2" }]);
    expect(withoutLinked([{ id: "e1" }], new Set())).toEqual([{ id: "e1" }]);
  });

  it("the allowance goes under Capital Allowances on the ITR12", () => {
    const exp = buildExpenditure([], false, 0, undefined, 8000.4);
    expect(exp.rows).toEqual([
      expect.objectContaining({ field: "Capital Allowances", rands: 8000 }),
    ]);
    expect(buildExpenditure([], false).rows).toEqual([]);
  });

  it("checks the work share", () => {
    expect(businessUseError("")).not.toBeNull();
    expect(businessUseError("0")).not.toBeNull();
    expect(businessUseError("101")).not.toBeNull();
    expect(businessUseError("70")).toBeNull();
  });
});
