import {
  employeeTaxPackCSV,
  employeeTaxPackHTML,
  estimateLabel,
  packIsEmpty,
  packRows,
  packTotals,
  type EmployeeTaxPack,
  type PackIRP5,
} from "@/lib/employeeTaxPack";

const irp5 = (o: Partial<PackIRP5> = {}): PackIRP5 => ({
  employer: "Employer A",
  gross: 100000,
  paye: 20000,
  pension: 5000,
  allowanceCode: null,
  allowance: 0,
  ...o,
});

const pack = (o: Partial<EmployeeTaxPack> = {}): EmployeeTaxPack => {
  const irp5s = o.irp5s ?? [irp5()];
  const t = packTotals(irp5s);
  return {
    taxYear: "2026/27",
    name: null,
    taxNumber: null,
    irp5s,
    totalPay: t.totalPay,
    totalPaye: t.totalPaye,
    allowances: t.allowances,
    travel: null,
    deductions: { retirementFromWork: t.retirementFromWork, ownRA: 0, medicalCredit: 0, homeOffice: 0, donations: 0, foreignExempt: 0 },
    sideIncome: null,
    estimate: null,
    ...o,
  };
};

describe("employee tax pack", () => {
  it("adds up pay, PAYE, pension and allowances by code across IRP5s", () => {
    const t = packTotals([
      irp5({ allowanceCode: "3701", allowance: 30000 }),
      irp5({ employer: "Employer B", gross: 50000, paye: 8000, pension: 0, allowanceCode: "3701", allowance: 10000 }),
      irp5({ employer: "Employer C", gross: 0, paye: 0, pension: 0, allowanceCode: "3703", allowance: 2000 }),
    ]);
    expect(t.totalPay).toBe(150000);
    expect(t.totalPaye).toBe(28000);
    expect(t.retirementFromWork).toBe(5000);
    expect(t.allowances).toEqual([
      { code: "3701", amount: 40000 },
      { code: "3703", amount: 2000 },
    ]);
  });

  it("is empty only when nothing at all is logged for the year", () => {
    expect(packIsEmpty(pack({ irp5s: [] }))).toBe(true);
    expect(packIsEmpty(pack())).toBe(false);
    const none = { retirementFromWork: 0, ownRA: 0, medicalCredit: 0, homeOffice: 0, donations: 0, foreignExempt: 0 };
    expect(packIsEmpty(pack({ irp5s: [], deductions: { ...none, medicalCredit: 4000 } }))).toBe(false);
    expect(packIsEmpty(pack({ irp5s: [], sideIncome: { income: 0, expenses: 0 } }))).toBe(true);
    expect(packIsEmpty(pack({ irp5s: [], sideIncome: { income: 5000, expenses: 0 } }))).toBe(false);
  });

  it("labels the estimate the way Home does", () => {
    expect(estimateLabel(1200)).toBe("You may owe SARS");
    expect(estimateLabel(-1200)).toBe("SARS may owe you");
  });

  it("only lists deductions and side income that have an amount", () => {
    const rows = packRows(pack({ sideIncome: { income: 9000, expenses: 1000 } }));
    const fields = rows.map((r) => r[1]);
    expect(fields).toContain("Retirement fund contributions");
    expect(fields).not.toContain("Donations (section 18A)");
    expect(rows.filter((r) => r[0] === "Side income")).toHaveLength(2);
    expect(rows.find((r) => r[1].startsWith("Tax taken off"))?.[2]).toBe("4102");
  });

  it("makes a CSV with a header and the estimate", () => {
    const csv = employeeTaxPackCSV(pack({ estimate: -4120 }));
    const lines = csv.split("\r\n");
    expect(lines[2]).toBe("Section,Field,IRP5 code,Amount (R)");
    expect(csv).toContain("Estimate,SARS may owe you,,4120");
  });

  it("escapes employer names in the PDF", () => {
    const html = employeeTaxPackHTML(
      pack({ irp5s: [irp5({ employer: "A<b>&Co" })] }),
      { text: "#000", textSub: "#666", border: "#ddd", primary: "#00f" },
      "10 December 2026",
    );
    expect(html).toContain("A&lt;b&gt;&amp;Co");
    expect(html).not.toContain("A<b>&Co");
  });
});

describe("other pay on an IRP5 (SARS coverage)", () => {
  it("counts bonus, benefits and the company car in total pay and lists them", () => {
    const { packTotals, packRows } = require("@/lib/employeeTaxPack");
    const irp5s = [{ employer: "Acme", gross: 300_000, paye: 40_000, pension: 0, allowanceCode: null, allowance: 0, other: 25_000, car: 12_000 }];
    expect(packTotals(irp5s).totalPay).toBe(337_000);
    const rows = packRows({
      taxYear: "2026/27", name: null, taxNumber: null, irp5s, totalPay: 337_000, totalPaye: 40_000, allowances: [],
      travel: null, deductions: { retirementFromWork: 0, ownRA: 0, medicalCredit: 0, homeOffice: 0, donations: 0, foreignExempt: 0 },
      sideIncome: null, estimate: null,
    });
    expect(rows.find((r: any[]) => r[1].startsWith("Bonus"))?.[3]).toBe(25_000);
    expect(rows.find((r: any[]) => r[2] === "3802")?.[3]).toBe(12_000);
  });
});
