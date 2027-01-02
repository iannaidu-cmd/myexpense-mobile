import { payeForPay, payrollFigures, uifForPay } from "@/lib/payroll";
import { allocate, certificateYear, certificatesCsv, personKey, type CertificateMonth } from "@/lib/staffCertificates";

// Builds a saved month the way payrollService.saveMonth does.
function month(iso: string, lines: number[], names: string[], payeOverride: number | null = null): CertificateMonth {
  const ym = { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
  const f = payrollFigures(ym, lines, payeOverride);
  return { month: iso, pay_lines: lines, pay_line_names: names, paye: f.paye, uif: f.uif, sdl: f.sdl };
}

describe("allocate", () => {
  it("splits to the cent and adds up exactly", () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts.reduce((s, n) => s + n, 0)).toBeCloseTo(100, 2);
    expect(parts).toEqual([33.34, 33.33, 33.33]);
  });
  it("gives nothing when there is nothing to split", () => {
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(50, [0, 0])).toEqual([0, 0]);
  });
});

describe("certificateYear", () => {
  const months = [
    month("2026-03-01", [30000, 4000], ["Thandi Mokoena", "Sipho Dlamini"]),
    month("2026-04-01", [30000, 4000], ["thandi mokoena ", "Sipho Dlamini"]),
    // Outside the 2026/27 PAYE year: not counted.
    month("2026-02-01", [30000], ["Thandi Mokoena"]),
  ];

  it("matches people across months by name and uses the tax tables per person", () => {
    const y = certificateYear(2027, months);
    expect(y.people.map((p) => p.name)).toEqual(["Sipho Dlamini", "Thandi Mokoena"]);
    const thandi = y.people.find((p) => p.key === personKey("Thandi Mokoena"))!;
    expect(thandi.months).toHaveLength(2);
    expect(thandi.gross).toBe(60000);
    expect(thandi.paye).toBeCloseTo(payeForPay(30000, "2026/27") * 2, 2);
    expect(thandi.uif).toBeCloseTo(uifForPay(30000) * 2, 2);
    expect(thandi.kind).toBe("IRP5");
  });

  it("makes an IT3(a) when no tax was taken off", () => {
    const sipho = certificateYear(2027, months).people.find((p) => p.name === "Sipho Dlamini")!;
    expect(sipho.paye).toBe(0);
    expect(sipho.kind).toBe("IT3(a)");
  });

  it("adds up to the EMP501 totals, including a typed PAYE", () => {
    const typed = [month("2026-05-01", [30000, 25000], ["A Person", "B Person"], 9000)];
    const y = certificateYear(2027, typed);
    expect(y.paye).toBeCloseTo(9000, 2);
    expect(y.total).toBeCloseTo(typed[0].paye + typed[0].uif + typed[0].sdl, 2);
  });

  it("flags missing ID and tax numbers, and picks them up once saved", () => {
    const before = certificateYear(2027, months);
    expect(before.people[0].missing).toEqual(["ID or passport number", "tax number"]);
    const after = certificateYear(2027, months, [
      { full_name: "Sipho Dlamini", id_number: "9001015800085", tax_number: "0123456789" },
    ]);
    expect(after.people.find((p) => p.name === "Sipho Dlamini")!.missing).toEqual([]);
  });

  it("counts pay saved without names separately", () => {
    const old = [{ month: "2026-06-01", pay_lines: [20000], pay_line_names: [], paye: 1000, uif: 354.24, sdl: 0 }];
    const y = certificateYear(2027, old);
    expect(y.people).toHaveLength(0);
    expect(y.unnamed.gross).toBe(20000);
    expect(y.unnamed.lines).toBe(1);
  });

  it("writes a CSV row per person with the SARS codes", () => {
    const text = certificatesCsv(certificateYear(2027, months), "Test (Pty) Ltd", "1 January 2027");
    expect(text).toContain("3601 Salary");
    expect(text).toContain("Thandi Mokoena,IRP5");
    expect(text).toContain("Sipho Dlamini,IT3(a)");
  });
});
