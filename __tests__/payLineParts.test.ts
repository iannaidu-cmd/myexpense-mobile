import { benefits, cleanParts, monthlyMedicalCredit, partCodes, partsFit, payeBase, salaryPart, sdlBase, uifBase } from "@/lib/payLineParts";
import { linePaye, payeForPay, payrollFigures, uifForPay } from "@/lib/payroll";
import { turnoverSalesThreeYears, type Disposal } from "@/lib/capitalGains";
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

  it("puts taxable benefits into the SDL base", () => {
    expect(benefits({ car: 4000, employerMedical: 1000 })).toBe(5000);
    expect(sdlBase(30000, { car: 4000 }, YEAR)).toBe(33200);
    expect(sdlBase(30000, { travel: 5000 }, YEAR)).toBe(29000);
  });

  it("takes pension off before SDL, but not before UIF (worked example)", () => {
    const p = { employerPension: 1000, pension: 1500 };
    expect(sdlBase(20000, p, YEAR)).toBe(18500);
    expect(Math.round(sdlBase(20000, p, YEAR) * 0.01 * 100) / 100).toBe(185);
    expect(uifBase(20000, p)).toBe(21000);
    expect(uifForPay(uifBase(20000, p))).toBe(354.24);
  });

  it("charges UIF on taxable benefits, without commission", () => {
    expect(uifBase(10000, { employerMedical: 2000 })).toBe(12000);
    expect(uifForPay(uifBase(10000, { employerMedical: 2000 }))).toBe(240);
    expect(uifBase(20000, { commission: 5000, travel: 5000 })).toBe(14000);
  });

  it("gives the medical aid credit for the people on it", () => {
    expect(monthlyMedicalCredit({ medical: 3000, medicalMembers: 1 }, YEAR)).toBe(376);
    expect(monthlyMedicalCredit({ medical: 3000, medicalMembers: 2 }, YEAR)).toBe(752);
    expect(monthlyMedicalCredit({ employerMedical: 3000, medicalMembers: 4 }, YEAR)).toBe(1260);
    expect(monthlyMedicalCredit({ medicalMembers: 2 }, YEAR)).toBe(0);
  });

  it("takes the credit off PAYE, never below zero", () => {
    const p = { medical: 3000, medicalMembers: 2 };
    expect(linePaye(30000, p, YEAR)).toBe(Math.round((payeForPay(30000, YEAR) - 752) * 100) / 100);
    expect(linePaye(8000, { medical: 1000, medicalMembers: 3 }, YEAR)).toBe(0);
  });

  it("keeps the member count only with a medical aid amount", () => {
    expect(cleanParts({ medicalMembers: 3 })).toBeNull();
    expect(cleanParts({ medical: 500, medicalMembers: 3 })).toEqual({ medical: 500, medicalMembers: 3 });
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
    expect(payrollFigures(YM, [40000], null, [{ car: 2000 }]).sdl).toBe(0);
    expect(payrollFigures(YM, [40000], null, [{ car: 5000 }]).sdl).toBe(440);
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

describe("turnover tax sales limit", () => {
  const sale = (sold_on: string, proceeds: number, kind: Disposal["kind"] = "business_asset") =>
    ({ id: sold_on + kind, kind, sold_on, proceeds, base_cost: 0, selling_costs: 0 }) as unknown as Disposal;

  it("adds business sales over this tax year and the two before", () => {
    const all = [sale("2026-05-01", 600000), sale("2025-06-01", 500000), sale("2024-07-01", 500000), sale("2023-07-01", 900000), sale("2026-05-02", 999999, "shares")];
    expect(turnoverSalesThreeYears(all, false, "2026/27")).toBe(1600000);
  });

  it("counts only the years since registration when shorter", () => {
    const all = [sale("2026-05-01", 600000), sale("2025-06-01", 500000), sale("2024-07-01", 500000)];
    expect(turnoverSalesThreeYears(all, false, "2026/27", undefined, "2025/26")).toBe(1100000);
  });

  it("counts a company's vehicles and property but not shares or crypto", () => {
    const all = [sale("2026-05-01", 400000, "property"), sale("2026-05-02", 300000, "business_asset"), sale("2026-05-03", 900000, "crypto")];
    expect(turnoverSalesThreeYears(all, true, "2026/27")).toBe(700000);
  });
});

describe("staff aged 65 or older and payroll donations", () => {
  const {
    ageGroupFromId, monthlyAdditionalMedicalCredit, payeBase: base, partCodes: codes, sdlBase: sdl, uifBase: uif,
  } = jest.requireActual("@/lib/payLineParts");
  const { payeForPay: paye, linePaye: line } = jest.requireActual("@/lib/payroll");
  const { taxDataForYear } = jest.requireActual("@/lib/taxRules");
  const { rebates } = taxDataForYear(YEAR);

  it("gives the secondary rebate at 65 and the tertiary at 75", () => {
    const under = paye(40000, YEAR);
    expect(paye(40000, YEAR, 65)).toBe(Math.round((under - rebates.secondary / 12) * 100) / 100);
    expect(paye(40000, YEAR, 75)).toBe(Math.round((under - (rebates.secondary + rebates.tertiary) / 12) * 100) / 100);
  });

  it("adds 33.3% of medical aid above three times the credit for 65 or older", () => {
    // Two people: credit R752; 3 x 752 = 2 256; paid 5 000; 33.3% of 2 744.
    const p = { medical: 5000, medicalMembers: 2, ageGroup: 65 };
    expect(monthlyAdditionalMedicalCredit(p, YEAR)).toBe(913.75);
    expect(monthlyAdditionalMedicalCredit({ ...p, ageGroup: undefined }, YEAR)).toBe(0);
    expect(monthlyAdditionalMedicalCredit({ ...p, medical: 2000 }, YEAR)).toBe(0);
    const full = paye(40000, YEAR, 65) - 752 - 913.75;
    expect(line(40000, p, YEAR)).toBe(Math.round(full * 100) / 100);
  });

  it("works out the age group from an SA ID for the tax year", () => {
    const today = new Date(2027, 0, 2);
    expect(ageGroupFromId("6203015800088", "2026/27", today)).toBeUndefined(); // turns 65 on 1 Mar 2027, next tax year
    expect(ageGroupFromId("6203015800088", "2027/28", today)).toBe(65);
    expect(ageGroupFromId("6302285800088", "2026/27", today)).toBeUndefined();
    expect(ageGroupFromId("6202285800088", "2026/27", today)).toBe(65);
    expect(ageGroupFromId("5101015800088", "2026/27", today)).toBe(75);
    expect(ageGroupFromId("9001015800088", "2026/27", today)).toBeUndefined();
    expect(ageGroupFromId("A1234567", "2026/27", today)).toBeNull();
  });

  it("takes payroll donations off PAYE and SDL up to 5%, not UIF, and shows all of it under 4030", () => {
    expect(base(20000, { donation: 500 }, YEAR)).toBe(19500);
    expect(base(20000, { donation: 3000 }, YEAR)).toBe(19000);
    expect(base(20000, { pension: 2000, donation: 3000 }, YEAR)).toBe(17100);
    expect(sdl(20000, { donation: 500 }, YEAR)).toBe(19500);
    expect(uif(20000, { donation: 500 })).toBe(20000);
    expect(codes(20000, { donation: 3000 })["4030"]).toBe(3000);
  });
});
