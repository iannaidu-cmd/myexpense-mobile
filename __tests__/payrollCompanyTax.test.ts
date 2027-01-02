import { companyYearTotals, withPayroll } from "@/lib/companyFigures";
import { companyYearForLabel } from "@/lib/companyYear";
import { buildItr14 } from "@/lib/itr14";

// Decision (30 Dec 2026): when the company runs payroll in MyExpense, the
// saved months feed company tax; months without payroll use the expenses.

const exp = (date: string, category: string, amount: number) => ({
  id: `${category}-${date}`,
  expense_date: date,
  amount,
  vat_amount: 0,
  category,
  is_deductible: true,
  receipt_url: null,
});

const expenses = [
  exp("2026-10-25", "Salaries and wages", 40000), // no payroll for October: kept
  exp("2026-11-07", "UIF and SDL", 800), // pays October's: kept
  exp("2026-11-25", "Salaries and wages", 41000), // November payroll saved: left out
  exp("2026-12-07", "UIF and SDL", 820), // pays November's: left out
  exp("2026-11-15", "Rent", 10000),
];
const payroll = [{ month: "2026-11-01", gross_pay: 42000, uif: 840, sdl: 420 }];

describe("payroll in company tax", () => {
  it("uses the saved month instead of that month's salary and levy expenses", () => {
    const rows = withPayroll(expenses, payroll);
    const by = (c: string) => rows.filter((r) => r.category === c).map((r) => r.amount).sort((a, b) => a - b);
    expect(by("Salaries and wages")).toEqual([40000, 42000]);
    // Company UIF share is half the EMP201 UIF, plus SDL: 420 + 420.
    expect(by("UIF and SDL")).toEqual([800, 840]);
    expect(by("Rent")).toEqual([10000]);
  });

  it("changes nothing when no payroll is saved", () => {
    expect(withPayroll(expenses, [])).toBe(expenses);
  });

  it("flows into the year's deductions and the ITR14 salaries line", () => {
    const year = companyYearForLabel(2, "2026/27");
    const t = companyYearTotals([], withPayroll(expenses, payroll), year, false);
    expect(t.deductions).toBe(40000 + 800 + 42000 + 840 + 10000);
    const company = {
      name: "Co",
      registration_number: null,
      income_tax_number: null,
      year_end_month: 2,
      vat_number: null,
      assessed_loss: null,
      turnover_tax_registered: false,
      owners_all_people: null,
      owners_hold_other_shares: null,
      investment_or_personal_services_over_20pct: null,
    } as any;
    const w = buildItr14(company, year, [], withPayroll(expenses, payroll), []);
    expect(w.totals.expenses).toBe(Math.round(t.deductions));
    // Payroll rows have no slip and never show as missing one.
    expect(w.missing.some((m) => m.kind === "no_slip" && /Payroll|UIF and SDL for/.test(m.title))).toBe(false);
  });
});
