import { buildItr14 } from "@/lib/itr14";
import { companyYearForLabel } from "@/lib/companyYear";
import {
  balanceOn,
  loanBalanceLines,
  loanTaxKind,
  loanYear,
  officialRateOn,
  repaymentError,
  type OwnerLoan,
} from "@/lib/ownerLoans";

const loan = (p: Partial<OwnerLoan> = {}): OwnerLoan => ({
  id: "L1",
  person_name: "Thandi",
  direction: "company_lent",
  reason: "shares",
  resident: true,
  interest_rate: 0,
  ...p,
});
// Company year 1 Mar 2026 to 28 Feb 2027 (365 days).
const START = "2026-03-01";
const END = "2027-02-28";
// Official rate days in that year: 92 at 7.75%, 122 at 8%, 151 at 8.25%.
const yearRateDays = 92 * 7.75 + 122 * 8 + 151 * 8.25;
const r2 = (n: number) => Math.round(n * 100) / 100;

describe("official rate", () => {
  it("follows SARS Table 3 by date", () => {
    expect(officialRateOn("2024-11-30")).toBeNull();
    expect(officialRateOn("2025-12-01")).toBe(7.75);
    expect(officialRateOn("2026-05-31")).toBe(7.75);
    expect(officialRateOn("2026-06-01")).toBe(8);
    expect(officialRateOn("2026-10-01")).toBe(8.25);
    expect(officialRateOn("2027-02-28")).toBe(8.25);
  });
});

describe("which tax", () => {
  it("shareholder in SA: deemed dividend; employee: fringe benefit; others: none", () => {
    expect(loanTaxKind(loan())).toBe("deemed_dividend");
    expect(loanTaxKind(loan({ reason: "employment" }))).toBe("fringe_benefit");
    expect(loanTaxKind(loan({ resident: false }))).toBe("none");
    expect(loanTaxKind(loan({ direction: "owner_lent", reason: null }))).toBe("none");
  });
});

describe("loan year", () => {
  it("interest-free loan to a shareholder all year: official interest day by day, 20% dividends tax", () => {
    const y = loanYear(loan(), [{ on_date: "2026-02-15", amount: 100000 }], START, END);
    const official = r2((100000 * yearRateDays) / 100 / 365);
    expect(y.opening).toBe(100000);
    expect(y.closing).toBe(100000);
    expect(y.officialInterest).toBe(official);
    expect(y.chargedInterest).toBe(0);
    expect(y.forgone).toBe(official);
    expect(y.dividendsTax).toBe(r2(official * 0.2));
    expect(y.usesLatestRate).toBe(true);
  });

  it("interest charged is taken off, and never goes below nil", () => {
    const e = [{ on_date: "2026-03-01", amount: 50000 }];
    const low = loanYear(loan({ interest_rate: 5 }), e, START, END);
    expect(low.chargedInterest).toBe(r2((50000 * 5 * 365) / 100 / 365));
    expect(low.forgone).toBe(r2(low.officialInterest - low.chargedInterest));
    const high = loanYear(loan({ interest_rate: 12 }), e, START, END);
    expect(high.forgone).toBe(0);
    expect(high.dividendsTax).toBe(0);
  });

  it("repayments lower what is owed from that day", () => {
    const e = [
      { on_date: "2026-03-01", amount: 20000 },
      { on_date: "2026-04-01", amount: -20000 },
    ];
    const y = loanYear(loan(), e, START, END);
    // 31 days in March at 7.75%.
    expect(y.officialInterest).toBe(r2((20000 * 7.75 * 31) / 100 / 365));
    expect(y.lent).toBe(20000);
    expect(y.repaid).toBe(20000);
    expect(y.closing).toBe(0);
  });

  it("employee loan: monthly amounts for the payslip, nothing while R3,000 or less", () => {
    const y = loanYear(loan({ reason: "employment" }), [{ on_date: "2026-03-01", amount: 60000 }], START, END);
    expect(y.tax).toBe("fringe_benefit");
    expect(y.dividendsTax).toBe(0);
    expect(y.months).toHaveLength(12);
    expect(y.months[0]).toMatchObject({ month: "2026-03", forgone: r2((60000 * 7.75 * 31) / 100 / 365) });
    const small = loanYear(loan({ reason: "employment" }), [{ on_date: "2026-03-01", amount: 3000 }], START, END);
    expect(small.forgone).toBe(0);
  });

  it("no tax for a non-resident shareholder or money the owner lent", () => {
    const e = [{ on_date: "2026-03-01", amount: 10000 }];
    expect(loanYear(loan({ resident: false }), e, START, END).forgone).toBe(0);
    const owner = loanYear(loan({ direction: "owner_lent", reason: null }), e, START, END);
    expect(owner.forgone).toBe(0);
    expect(owner.officialInterest).toBe(0);
    expect(owner.closing).toBe(10000);
  });
});

describe("balances and repayments", () => {
  it("balance on a day counts entries up to and including it", () => {
    const e = [
      { on_date: "2026-03-01", amount: 1000 },
      { on_date: "2026-03-05", amount: -400 },
    ];
    expect(balanceOn(e, "2026-03-04")).toBe(1000);
    expect(balanceOn(e, "2026-03-05")).toBe(600);
  });

  it("a repayment must be more than nil and not more than is owed", () => {
    expect(repaymentError(0, 500)).toMatch(/more than R0/);
    expect(repaymentError(600, 500)).toMatch(/more than is still owed/);
    expect(repaymentError(500, 500)).toBeNull();
  });
});

describe("ITR14 balance sheet", () => {
  const loans = [
    loan({ id: "a" }),
    loan({ id: "b", interest_rate: 7 }),
    loan({ id: "c", direction: "owner_lent", reason: null }),
    loan({ id: "d" }),
  ];
  const entries = {
    a: [{ on_date: "2026-05-01", amount: 1000.4 }],
    b: [{ on_date: "2026-05-01", amount: 2000 }],
    c: [{ on_date: "2026-05-01", amount: 5000 }],
    d: [{ on_date: "2026-05-01", amount: 900 }, { on_date: "2026-06-01", amount: -900 }],
  };

  it("micro form adds every loan to the company into one field, paid-off loans left out", () => {
    expect(loanBalanceLines("micro", loans, entries, END)).toEqual([
      { label: "Non-current assets – Long-term loans.", rands: 3000, side: "asset" },
      { label: "Non-current liabilities – Long-term loans & provisions.", rands: 5000, side: "liability" },
    ]);
  });

  it("small form splits interest-free and interest-bearing", () => {
    const lines = loanBalanceLines("small", loans, entries, END);
    expect(lines.map((l) => [l.label, l.rands])).toEqual([
      ["Long term loans – interest free.", 1000],
      ["Long term loans – interest bearing.", 2000],
      ["Long-term loan.", 5000],
    ]);
  });

  it("the worksheet carries the lines only when loans are passed in", () => {
    const company = {
      name: "Test (Pty) Ltd", registration_number: "2020/000001/07", income_tax_number: "9000000000",
      year_end_month: 2, vat_number: null, owners_all_people: true, owners_hold_other_shares: false,
      turnover_tax_registered: false,
    } as any;
    const year = companyYearForLabel(2, "2026/27");
    expect(buildItr14(company, year, [], [], []).balanceSheet).toEqual([]);
    const w = buildItr14(company, year, [], [], [], { loans, entries });
    expect(w.balanceSheet.length).toBeGreaterThan(0);
    expect(w.balanceSheet[0].side).toBe("asset");
  });
});
