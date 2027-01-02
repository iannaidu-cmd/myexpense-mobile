jest.mock("@/lib/supabase", () => ({ supabase: { from: jest.fn(), auth: { getSession: jest.fn(), onAuthStateChange: jest.fn() } } }));
jest.mock("expo-print", () => ({ printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

import { payrollFigures } from "@/lib/payroll";
import { sarsDatesFor } from "@/lib/sarsDates";
import { staffCostFor } from "@/services/payrollService";

describe("a sole proprietor's payroll dates", () => {
  const today = new Date(2027, 2, 10); // 10 Mar 2027

  it("adds the EMP201s and EMP501s for someone who runs payroll", () => {
    const ids = sarsDatesFor({ earningType: "self_employed", payroll: { done: [] }, today }).map((d) => d.id);
    expect(ids).toContain("co-emp201-2027-3");
    expect(ids).toContain("co-emp501-annual-2027");
    expect(ids).toContain("co-emp501-interim-2027");
  });

  it("drops an EMP201 marked as paid and an EMP501 marked as sent", () => {
    const ids = sarsDatesFor({
      earningType: "self_employed",
      payroll: { done: ["co-emp201-2027-3", "co-emp501-annual-2027"] },
      today,
    }).map((d) => d.id);
    expect(ids).not.toContain("co-emp201-2027-3");
    expect(ids).not.toContain("co-emp501-annual-2027");
  });

  it("adds nothing without payroll, or for an employee", () => {
    const none = sarsDatesFor({ earningType: "self_employed", today }).map((d) => d.id);
    expect(none.some((id) => id.startsWith("co-emp"))).toBe(false);
    const employee = sarsDatesFor({ earningType: "employee", payroll: { done: [] }, today }).map((d) => d.id);
    expect(employee.some((id) => id.startsWith("co-emp"))).toBe(false);
  });
});

describe("the Staff costs expense a payroll month makes", () => {
  it("is the gross pay plus the employer's UIF half and the SDL, dated the month's last day", () => {
    const f = payrollFigures({ year: 2027, month: 2 }, [20000, 30000]);
    const c = staffCostFor({ month: "2027-02-01", gross_pay: f.gross, uif: f.uif, sdl: f.sdl });
    expect(c.amount).toBeCloseTo(f.gross + f.uif / 2 + f.sdl, 2);
    expect(c.expense_date).toBe("2027-02-28");
    expect(c.tax_year).toBe("2026/27");
    expect(c.vendor).toBe("Payroll for February 2027");
  });
});
