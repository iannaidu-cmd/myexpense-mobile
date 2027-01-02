import { benefits, cleanParts, partCodes, partsFit, payeBase, salaryPart, sdlBase } from "@/lib/payLineParts";
import { payeForPay, payrollFigures } from "@/lib/payroll";
import { certificateYear, certificatesCsv } from "@/lib/staffCertificates";
import { staffCostFor } from "@/services/payrollService";
import { withPayroll } from "@/lib/companyFigures";

jest.mock("@/lib/supabase", () => ({ supabase: {} }));

const YM = { year: 2026, month: 12 };
const YEAR = "2026/27";

describe("pay details for one person", () => {
  it("keeps only positive amounts", () => {
    expect(cleanParts({ bonus: 0, travel: -5, car: 1000 })).toEqual({ car: 1000 });
    expect(cleanParts({})).toBeNull();
    expect(cleanParts(null)).toBeNull();
  });

  it("takes bonus, commission, overtime and travel out of salary (3601)", () => {
    const p = { bonus: 5000, commission: 2000, overtime: 1000, travel: 3000 };
    expect(salaryPart(30000, p)).toBe(19000);
    expect(partsFit(30000, p)).toBe(true);
    expect(partsFit(10000, p)).toBe(false);
  });

  it("taxes 80% of a travel allowance and a car benefit, and benefits in full", () => {
    expect(payeBase(20000, { travel: 5000 }, YEAR)).toBe(19000);
    expect(payeBase(20000, { car: 5000 }, YEAR)).toBe(24000);
    expect(payeBase(20000, { employerMedical: 2000 }, YEAR)).toBe(22000);
  });

  it("takes pension and annuity off, up to 27.5%", () => {
    expect(payeBase(20000, { pension: 1500, annuity: 500 }, YEAR)).toBe(18000);
    expect(payeBase(20000, { pension: 10000 }, YEAR)).toBe(14500);
  });

  it("reports employer contributions under both codes and in 4001/4005", () => {
    const c = partCodes(25000, { employerMedical: 1500, medical: 1000, employerPension: 2000, pension: 1250 });
    expect(c["3810"]).toBe(1500);
    expect(c["4474"]).toBe(1500);
    expect(c["4005"]).toBe(2500);
    expect(c["3817"]).toBe(2000);
    expect(c["4472"]).toBe(2000);
    expect(c["4001"]).toBe(3250);
    expect(c["3601"]).toBe(25000);
  });

  it("puts benefits into the SDL base", () => {
    expect(benefits({ car: 4000, employerMedical: 1000 })).toBe(5000);
    expect(sdlBase(30000, { car: 4000 })).toBe(34000);
  });
});

describe("payroll figures with pay details", () => {
  it("gives the same figures as before when there are no details", () => {
    expect(payrollFigures(YM, [21000, 21000], null, [])).toEqual(payrollFigures(YM, [21000, 21000]));
  });

  it("estimates PAYE on the taxed pay", () => {
    const f = payrollFigures(YM, [20000], null, [{ car: 5000 }]);
    expect(f.payeEstimate).toBe(payeForPay(24000, YEAR));
    expect(f.gross).toBe(20000);
  });

  it("keeps details with their line when a line of 0 is dropped", () => {
    const f = payrollFigures(YM, [0, 20000], null, [{ car: 99999 }, { car: 5000 }]);
    expect(f.payeEstimate).toBe(payeForPay(24000, YEAR));
  });

  it("charges SDL on benefits once the year's pay passes the threshold", () => {
    expect(payrollFigures(YM, [40000]).sdl).toBe(0);
    expect(payrollFigures(YM, [40000], null, [{ car: 2000 }]).sdl).toBe(420);
  });
});

describe("staff certificates with pay details", () => {
  const month = (m: string, gross: number, parts: object | null) => {
    const f = payrollFigures({ year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)) }, [gross], null, [parts as any]);
    return { month: `${m}-01`, pay_lines: [gross], pay_line_names: ["Thandi Mokoena"], pay_line_parts: [parts as any], paye: f.paye, uif: f.uif, sdl: f.sdl };
  };
  const months = [month("2026-03", 30000, { bonus: 5000, pension: 2000 }), month("2026-04", 25000, { travel: 3000, employerMedical: 1500 })];

  it("adds up each code over the year", () => {
    const p = certificateYear(2027, months).people[0];
    expect(p.gross).toBe(55000);
    expect(p.codes["3601"]).toBe(47000);
    expect(p.codes["3605"]).toBe(5000);
    expect(p.codes["3701"]).toBe(3000);
    expect(p.codes["3810"]).toBe(1500);
    expect(p.codes["4001"]).toBe(2000);
    expect(p.codes["4005"]).toBe(1500);
  });

  it("shows only the codes in use in the CSV", () => {
    const text = certificatesCsv(certificateYear(2027, months), "Test (Pty) Ltd", "2 January 2027");
    expect(text).toContain("3605 Bonus");
    expect(text).toContain("3701 Travel allowance");
    expect(text).not.toContain("3606 Commission");
  });
});

describe("staff costs with pay details", () => {
  it("adds medical aid and pension the employer pays to the sole proprietor's cost", () => {
    const c = staffCostFor({ month: "2027-02-01", gross_pay: 20000, uif: 400, sdl: 0, pay_line_parts: [{ employerMedical: 1500, car: 3000 }] });
    expect(c.amount).toBe(21700);
  });

  it("adds them to the company's salaries", () => {
    const rows = withPayroll([], [{ month: "2027-02-01", gross_pay: 20000, uif: 400, sdl: 0, pay_line_parts: [{ employerPension: 1000 }] }]);
    expect(rows.find((r) => r.id === "payroll-2027-02-salaries")!.amount).toBe(21000);
  });
});
