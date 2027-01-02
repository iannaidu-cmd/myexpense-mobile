import { BS_FIELDS, assetTestForm, balanceSheetFor, bsValueError } from "@/lib/balanceSheet";
import { companyYearForLabel } from "@/lib/companyYear";
import { buildItr14, itr14Csv, type Itr14Company } from "@/lib/itr14";

const company: Itr14Company = {
  name: "Test Co (Pty) Ltd",
  registration_number: "2024/123456/07",
  income_tax_number: "9012345678",
  year_end_month: 2,
  vat_number: null,
  assessed_loss: null,
  turnover_tax_registered: false,
  owners_all_people: true,
  owners_hold_other_shares: false,
  investment_or_personal_services_over_20pct: false,
  turnover_tax_answers: { personal_service_provider: false },
};
const year = companyYearForLabel(2, "2026/27");

describe("balance sheet fields (SARS IT-GEN-04-G01 rev 20)", () => {
  it("has the Micro (13.2.12) and Small (14.2.20) fields", () => {
    expect(BS_FIELDS.micro).toHaveLength(11);
    expect(BS_FIELDS.small).toHaveLength(19);
    expect(BS_FIELDS.micro[0].label).toBe("Non-current assets - Property, plant and equipment.");
    expect(BS_FIELDS.small.find((f) => f.key === "overdraft")!.label).toBe("Overdraft and interest-bearing short-term borrowings.");
  });
});

describe("balanceSheetFor", () => {
  it("adds up typed values, fills loans in, and lists what's missing", () => {
    const b = balanceSheetFor(
      "micro",
      { values: { ppe: 100000, cash: 50000, equity: 120000 }, descriptions: {} },
      [{ label: "Non-current liabilities – Long-term loans & provisions.", rands: 30000, side: "liability" }],
      80000,
    );
    expect(b.totalAssets).toBe(150000);
    expect(b.totalEquityAndLiabilities).toBe(150000);
    expect(b.difference).toBe(0);
    expect(b.lines.find((l) => l.field.key === "lt_loans_liability")!.fromLoans).toBe(true);
    expect(b.lines.find((l) => l.field.key === "ppe")!.hint).toBe(80000);
    expect(b.missing.map((f) => f.key)).toEqual(["vehicles", "lt_loans_asset", "inventory", "receivables", "other_assets", "payables", "other_el"]);
    expect(b.complete).toBe(false);
  });

  it("a typed value wins over the loans figure", () => {
    const b = balanceSheetFor(
      "micro",
      { values: { lt_loans_liability: 25000 }, descriptions: {} },
      [{ label: "Non-current liabilities – Long-term loans & provisions.", rands: 30000, side: "liability" }],
    );
    const l = b.lines.find((x) => x.field.key === "lt_loans_liability")!;
    expect(l.value).toBe(25000);
    expect(l.fromLoans).toBe(false);
  });

  it("is complete when every field is there, it balances, and 'other' fields are described", () => {
    const values = Object.fromEntries(BS_FIELDS.small.map((f) => [f.key, 0]));
    values.cash = 1000;
    values.other_capital = 1000;
    const b = balanceSheetFor("small", { values, descriptions: {} });
    expect(b.needDescription.map((f) => f.key)).toEqual(["other_capital"]);
    expect(balanceSheetFor("small", { values, descriptions: { other_capital: "Retained earnings" } }).complete).toBe(true);
  });
});

describe("the asset test moves the form up", () => {
  it("follows SARS section 3", () => {
    expect(assetTestForm("micro", 5_000_000)).toBe("micro");
    expect(assetTestForm("micro", 5_000_001)).toBe("small");
    expect(assetTestForm("micro", 10_000_001)).toBe("medium_large");
    expect(assetTestForm("small", 10_000_001)).toBe("medium_large");
    expect(assetTestForm("micro", null)).toBe("micro");
  });

  it("the worksheet uses the typed balances for the form and prints the fields", () => {
    const small = buildItr14(company, year, [], [], [], undefined, { values: { ppe: 6_000_000 }, descriptions: {} });
    expect(small.form).toBe("small");
    expect(small.formNote).toContain("over the R5");
    const micro = buildItr14(company, year, [], [], [], undefined, { values: { cash: 1000, equity: 1000 }, descriptions: {} });
    expect(micro.form).toBe("micro");
    expect(micro.balance!.totalAssets).toBe(1000);
    expect(itr14Csv(micro, "1 January 2027")).toContain("Current assets – Cash and cash equivalents.,1000");
  });
});

describe("typed amounts", () => {
  it("are whole rands, negative only for equity", () => {
    const equity = BS_FIELDS.micro.find((f) => f.key === "equity")!;
    const cash = BS_FIELDS.micro.find((f) => f.key === "cash")!;
    expect(bsValueError(cash, "100.50")).toBe("Whole rands, no cents");
    expect(bsValueError(cash, "-5")).toBe("Can't be less than 0");
    expect(bsValueError(equity, "-10000")).toBeNull();
  });
});
