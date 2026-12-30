import { emp201HTML } from "@/lib/emp201";
import {
  emp201Due,
  emp201MonthFor,
  emp201Totals,
  emp501Csv,
  emp501HTML,
  emp501Periods,
  emp501Summary,
  emp501YearFor,
  payeForPay,
  payrollFigures,
  uifForPay,
} from "@/lib/payroll";
import { companySarsDatesFor } from "@/lib/sarsDates";
import { vat201Figures, vat201HTML } from "@/lib/vat201";

const C = { text: "#000", textSub: "#666", border: "#ddd" };
const DEC = { year: 2026, month: 12 };

describe("payroll figures (C16)", () => {
  it("matches the brief's design check: 2 staff on R21 000", () => {
    const f = payrollFigures(DEC, [21000, 21000]);
    expect(f.gross).toBe(42000);
    expect(f.staff).toBe(2);
    expect(f.paye).toBe(4682);
    expect(Math.round(f.uif)).toBe(708);
    expect(f.sdl).toBe(420);
    expect(Math.round(f.liability)).toBe(5810);
    expect(f.payeYear).toBe("2026/27");
    expect(f.tablesYear).toBe("2026/27");
  });

  it("caps UIF at R17 712 a month", () => {
    expect(uifForPay(30000)).toBe(354.24);
    expect(uifForPay(10000)).toBe(200);
  });

  it("charges SDL only above R500 000 a year", () => {
    expect(payrollFigures(DEC, [41000]).sdl).toBe(0);
    expect(payrollFigures(DEC, [41700]).sdl).toBe(417);
  });

  it("gives no PAYE below the tax threshold", () => {
    expect(payeForPay(8000, "2026/27")).toBe(0);
  });

  it("uses the owner's PAYE when typed", () => {
    const f = payrollFigures(DEC, [21000, 21000], 4500);
    expect(f.paye).toBe(4500);
    expect(f.payeFromPayroll).toBe(true);
    expect(f.payeEstimate).toBe(4682);
  });

  it("falls back to the newest tables for a year not in the app yet", () => {
    const f = payrollFigures({ year: 2099, month: 4 }, [21000]);
    expect(f.payeYear).toBe("2099/00");
    expect(f.tablesYear).toBe("2026/27");
  });
});

describe("EMP201 dates and totals", () => {
  it("is due by the 7th of the next month", () => {
    expect(emp201Due(DEC).toDateString()).toBe(new Date(2027, 0, 7).toDateString());
  });

  it("shows last month until its EMP201 is due, then this month", () => {
    expect(emp201MonthFor(new Date(2027, 0, 5))).toEqual(DEC);
    expect(emp201MonthFor(new Date(2027, 0, 8))).toEqual({ year: 2027, month: 1 });
    expect(emp201MonthFor(new Date(2026, 11, 30))).toEqual(DEC);
  });

  it("takes ETI off PAYE, never below zero, and carries the rest forward", () => {
    const t = emp201Totals(DEC, { paye: 1000, uif: 200, sdl: 0 }, { calculated: 1500, broughtForward: 0 });
    expect(t.etiUtilised).toBe(1000);
    expect(t.etiCarryForward).toBe(500);
    expect(t.payePayable).toBe(0);
    expect(t.totalPayable).toBe(200);
    expect(t.payrollLiability).toBe(1200);
  });

  it("brings no ETI forward into March or September", () => {
    const t = emp201Totals({ year: 2027, month: 3 }, { paye: 1000, uif: 0, sdl: 0 }, { calculated: 0, broughtForward: 800 });
    expect(t.etiBroughtForward).toBe(0);
    expect(t.payePayable).toBe(1000);
  });

  it("fills the EMP201 worksheet with SARS's field names", () => {
    const html = emp201HTML(
      { companyName: "Co", year: 2026, month: 12, employees: [], generatedOn: "30 Dec 2026", payroll: payrollFigures(DEC, [21000, 21000]) },
      C,
    );
    for (const label of ["PAYE Liability", "SDL Liability", "UIF Liability", "Payroll Liability", "ETI Brought Forward", "ETI Calculated", "ETI Utilised", "PAYE Payable", "Total Payable"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("R 4");
    expect(html).toContain("Not issued by SARS");
    expect(html).toContain("no ETI is included");
  });

  it("leaves payroll fields blank without a payroll", () => {
    const html = emp201HTML({ companyName: "Co", year: 2026, month: 12, employees: [], generatedOn: "x" }, C);
    expect(html).toContain("From your payroll");
  });
});

describe("EMP501 (year-end tab)", () => {
  it("covers March to August and March to February", () => {
    const [interim, annual] = emp501Periods(2027);
    expect(interim.code).toBe("202608");
    expect(interim.months).toHaveLength(6);
    // 31 Oct 2026 is a Saturday.
    expect(interim.due.toDateString()).toBe(new Date(2026, 9, 30).toDateString());
    expect(interim.opens?.toDateString()).toBe(new Date(2026, 8, 21).toDateString());
    expect(annual.code).toBe("202702");
    expect(annual.months).toHaveLength(12);
    expect(annual.due.toDateString()).toBe(new Date(2027, 4, 31).toDateString());
    // SARS hasn't announced the 2027 window.
    expect(annual.opens).toBeNull();
  });

  it("shows the year just ended until the end of May", () => {
    expect(emp501YearFor(new Date(2026, 11, 30))).toBe(2027);
    expect(emp501YearFor(new Date(2027, 3, 10))).toBe(2027);
    expect(emp501YearFor(new Date(2027, 5, 1))).toBe(2028);
  });

  it("adds up the months entered and what's still due", () => {
    const [interim] = emp501Periods(2027);
    const s = emp501Summary(interim, [
      { month: "2026-03-01", paye: 1000, uif: 200, sdl: 100, eti_utilised: 0, amount_paid: 1300, paid_on: "2026-04-07" },
      { month: "2026-04-01", paye: 1000, uif: 200, sdl: 100, eti_utilised: 300, amount_paid: null, paid_on: null },
    ]);
    expect(s.total).toBe(2600);
    expect(s.payments).toBe(1300);
    expect(s.dueByYou).toBe(1000);
    expect(s.missing).toHaveLength(4);
    expect(s.unpaid).toHaveLength(1);
    const html = emp501HTML(s, "Co", "30 Dec 2026", C);
    expect(html).toContain("Total Monthly Liability");
    expect(html).toContain("Not entered in MyExpense");
    expect(emp501Csv(s, "Co", "30 Dec 2026")).toContain("Annual Total,2000.00,200.00,400.00,2600.00,300.00,1300.00");
  });
});

describe("company SARS dates", () => {
  it("drops an EMP201 marked as paid", () => {
    const today = new Date(2026, 11, 30);
    const all = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: true, today });
    expect(all.some((d) => d.id === "co-emp201-2026-12")).toBe(true);
    const done = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: true, today, done: ["co-emp201-2026-12"] });
    expect(done.some((d) => d.id === "co-emp201-2026-12")).toBe(false);
  });
});

describe("VAT201 worksheet (L5)", () => {
  const input = {
    companyName: "Co",
    vatNumber: "4123456789",
    period: { start: "2027-01-01", end: "2027-02-28" },
    periodLabel: "January and February 2027",
    income: [
      { amount: 115000, vat_amount: 15000, source: "Sales", date: "2027-01-10" },
      { amount: 5000, vat_amount: 0, source: "Sales", date: "2027-01-12" },
      { amount: 2000, vat_amount: 0, source: "Interest Received", date: "2027-02-01" },
    ],
    expenses: [
      { amount: 11500, vat_amount: 1500, category: "Equipment & Tools", is_deductible: true },
      { amount: 2300, vat_amount: 300, category: "Rent", is_deductible: true },
      { amount: 1150, vat_amount: 150, category: "Meals & Entertainment", is_deductible: true },
    ],
    assetsSold: [],
    generatedOn: "30 Dec 2026",
  };

  it("maps the company's figures to VAT201 fields", () => {
    const f = vat201Figures(input as any);
    expect(f.taxPeriod).toBe("202702");
    expect(f.field1).toBe(115000);
    expect(f.field4).toBe(15000);
    expect(f.field4Auto).toBe(15000);
    expect(f.field14).toBe(1500);
    expect(f.field15).toBe(300);
    expect(f.field19).toBe(1800);
    expect(f.field20).toBe(13200);
    expect(f.incomeWithoutVat).toBe(7000);
  });

  it("uses SARS's field names and marks what isn't recorded", () => {
    const html = vat201HTML(input as any, C);
    expect(html).toContain("Standard rate (excluding capital goods and/or services and accommodation)");
    expect(html).toContain("VAT Payable /Refundable (Total A - Total B)");
    expect(html).toContain("If it applies");
    expect(html).toContain("Income with no VAT in this period");
    expect(html).toContain("Not issued by SARS");
  });
});
