import { companyTaxFor, companyYearTotals } from "@/lib/companyFigures";
import { assetsYearTotals } from "@/lib/assets";
import { companyYearForLabel } from "@/lib/companyYear";
import {
  TAXABLE_INCOME_LINE,
  buildItr14,
  itr14Csv,
  itr14FormFor,
  itr14HTML,
  type Itr14Asset,
  type Itr14Company,
  type Itr14Expense,
  type Itr14Income,
  type Itr14Line,
} from "@/lib/itr14";

const year = companyYearForLabel(2, "2026/27"); // 1 Mar 2026 – 28 Feb 2027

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

const exp = (id: string, category: string, amount: number, slip = true, date = "2026-06-10"): Itr14Expense => ({
  id,
  expense_date: date,
  amount,
  category,
  is_deductible: true,
  receipt_url: slip ? "x.jpg" : null,
  vendor: `Vendor ${id}`,
});
const inc = (source: string, amount: number, date = "2026-07-01"): Itr14Income => ({ date, amount, source });

const value = (lines: Itr14Line[], label: string) => {
  const l = lines.find((x) => x.label === label);
  if (!l) throw new Error(`no line ${label}`);
  return l.value.kind === "rands" ? l.value.value : l.value.kind === "text" ? l.value.value : null;
};

describe("ITR14 form type (SARS guide section 3)", () => {
  it("picks Micro, Small or Medium to Large from the sales", () => {
    expect(itr14FormFor(1_000_000, 1_000_000)).toBe("micro");
    expect(itr14FormFor(1_000_001, 1_000_001)).toBe("small");
    expect(itr14FormFor(20_000_000, 20_000_000)).toBe("small");
    expect(itr14FormFor(20_000_001, 20_000_001)).toBe("medium_large");
  });
});

describe("ITR14 worksheet, Small Business form", () => {
  const income = [inc("Sales", 1_500_000.4), inc("Fees for Services", 300_000), inc("Interest Received", 4_000), inc("Sales", 99_999, "2027-03-01")];
  const expenses = [
    exp("1", "Rent", 120_000),
    exp("2", "Professional Fees", 24_000),
    exp("3", "Salaries and wages", 400_000),
    exp("4", "Travel & Transport", 30_000),
    exp("5", "Bank Charges", 5_000, false),
    exp("6", "Trading stock and materials", 200_000),
    exp("7", "Equipment & Tools", 9_000),
    { ...exp("8", "Personal / Other", 1_000), is_deductible: false },
  ];
  const assets: Itr14Asset[] = [
    { id: "a1", name: "Bakkie", cost: 300_000, in_use_on: "2026-03-01", method: "s12e_50_30_20", useful_life_years: null, sold_on: null, sold_for: null },
    { id: "a2", name: "Laptop", cost: 24_000, in_use_on: "2026-03-01", method: "wear_and_tear", useful_life_years: 3, sold_on: null, sold_for: null },
  ];
  const w = buildItr14(company, year, income, expenses, assets);
  const statement = w.incomeStatement[1].lines;

  it("uses the Small Business form and SARS's field names", () => {
    expect(w.form).toBe("small");
    expect(value(w.particulars, "Financial year-end (CCYYMMDD)")).toBe("20270228");
    expect(value(w.particulars, "Year of Assessment")).toBe("2027");
    expect(value(w.incomeStatement[0].lines, "Sales (Turnover).")).toBe(1_800_000);
    expect(value(w.incomeStatement[0].lines, "Less: Purchases.")).toBe(200_000);
    expect(value(w.incomeStatement[0].lines, "Plus: Closing stock.")).toBeNull();
    expect(value(statement, "Interest (excluding SARS interest (s7E)).")).toBe(4_000);
    expect(value(statement, "Admin, Management, secretarial fees, rentals.")).toBe(120_000);
    expect(value(statement, "Consulting, legal, and professional fees.")).toBe(24_000);
    expect(value(statement, "Salaries and Wages (incl. Medical, Pension and Provident Fund Contributions).")).toBe(400_000);
    expect(value(statement, "Travelling expenses.")).toBe(30_000);
    expect(value(statement, "Other expenses (excluding expenses listed above).")).toBe(14_000);
    expect(value(statement, "Depreciation.")).toBeNull();
    expect(w.otherExpenses).toEqual([
      { label: "Equipment & Tools", amount: 9_000 },
      { label: "Bank Charges", amount: 5_000 },
    ]);
  });

  it("answers the small business questions from the company's answers", () => {
    expect(value(w.sbc!.lines, "Is the company a Small Business Corporation as defined in s12E?")).toBe("Y");
    expect(value(w.sbc!.lines, "State the gross income, as defined in s1, of the company.")).toBe(1_804_000);
    expect(
      value(w.sbc!.lines, "Does the company declare that all of the shareholders/members were natural persons (individuals) throughout the year of assessment?"),
    ).toBe("Y");
  });

  it("puts each asset's allowance on its own SARS line", () => {
    const tax = w.taxComputation.lines;
    expect(value(tax, "Plant and machinery where company qualifies as an SBC (s12E)")).toBe(150_000);
    expect(value(tax, "Wear and tear allowance (s11(e))")).toBe(8_000);
    expect(w.assets.map((a) => a.rule)).toEqual(["s12E, 50/30/20, year 1", "Wear and tear allowance (s11(e)), 3 years, year 1"]);
  });

  it("matches company Home: the same taxable amount and tax estimate", () => {
    const totals = companyYearTotals(income, expenses, year, false);
    const allowances = assetsYearTotals(assets, 2, year).net;
    const home = companyTaxFor(totals, company, allowances, year.endIso);
    expect(w.estimate.tax).toBe(Math.round(home.tax));
    expect(value(w.taxComputation.lines, TAXABLE_INCOME_LINE)).toBe(Math.round(totals.income - totals.deductions - allowances));
  });

  it("lists what's missing", () => {
    expect(w.missing.map((m) => m.kind)).toEqual(["big_equipment", "no_slip"]);
    const bare = buildItr14({ ...company, income_tax_number: null, owners_all_people: null }, year, income, [], []);
    expect(bare.missing.map((m) => m.kind)).toEqual(["tax_number", "sbc_questions"]);
  });

  it("writes whole rands only, and the CSV and PDF say they are not from SARS", () => {
    const all = [...w.particulars, ...w.incomeStatement.flatMap((s) => s.lines), ...w.taxComputation.lines];
    for (const l of all) if (l.value.kind === "rands") expect(Number.isInteger(l.value.value)).toBe(true);
    const csv = itr14Csv(w, "30 December 2026");
    expect(csv.split("\n")[0]).toBe("Section,Field,Value");
    expect(csv).toContain("Not issued by SARS");
    const html = itr14HTML(w, company, "30 December 2026", { text: "#000", textSub: "#666", border: "#ddd" }, "TT03 note");
    expect(html).toContain("Not issued by SARS");
    expect(html).toContain("TT03 note");
    expect(html).toContain("Page 3 of 3");
  });
});

describe("ITR14 worksheet, Micro Business form", () => {
  const w = buildItr14(
    company,
    year,
    [inc("Sales", 600_000), inc("Rental Income", 50_000)],
    [exp("1", "Utilities", 12_000), exp("2", "Rent", 60_000), exp("3", "Insurance", 6_000), exp("4", "Trading stock and materials", 100_000)],
    [],
  );
  const statement = w.incomeStatement[1].lines;

  it("uses the Micro Business headings and has no SBC block", () => {
    expect(w.form).toBe("micro");
    expect(w.sbc).toBeNull();
    expect(value(w.incomeStatement[0].lines, "Less: Cost of sales")).toBe(100_000);
    expect(value(statement, "Municipal charges (electricity, water, sewerage, refuse, rates & taxes)")).toBe(12_000);
    expect(value(statement, "Repairs, maintenance, insurance, alterations and improvements.")).toBe(6_000);
    expect(value(statement, "Other expenses (excluding expenses listed above).")).toBe(60_000);
    expect(value(statement, "Other income.")).toBe(50_000);
  });
});

describe("ITR14 recoupment line by year of assessment", () => {
  const sold: Itr14Asset = { id: "a", name: "Van", cost: 100_000, in_use_on: "2024-03-01", method: "s12e_50_30_20", useful_life_years: null, sold_on: "2026-09-01", sold_for: 60_000 };
  it("is 'Recoupments' from 2027", () => {
    const w = buildItr14(company, year, [inc("Sales", 2_000_000)], [], [sold]);
    // Tax value left after 50% and 30%: R20 000, sold for R60 000.
    expect(value(w.taxComputation.lines, "Recoupments")).toBe(40_000);
  });
  it("uses the 2024–2026 wording before that", () => {
    const w = buildItr14(company, companyYearForLabel(2, "2025/26"), [inc("Sales", 2_000_000, "2025-07-01")], [], [{ ...sold, sold_on: "2025-09-01" }]);
    expect(
      w.taxComputation.lines.some((l) => l.label.startsWith("Recoupments (excl. wear and tear) (s8(4))")),
    ).toBe(true);
  });
});
