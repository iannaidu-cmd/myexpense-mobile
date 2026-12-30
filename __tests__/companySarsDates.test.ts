import { companyYearFor, companyYearForLabel, inCompanyYear } from "@/lib/companyYear";
import { companySarsDatesFor, dividendsTaxDue } from "@/lib/sarsDates";

const ymd = (d: Date | null) =>
  d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "TBC";

describe("company financial year", () => {
  it("February year end matches the personal tax year", () => {
    const y = companyYearForLabel(2, "2026/27");
    expect(y.startIso).toBe("2026-03-01");
    expect(y.endIso).toBe("2027-02-28");
  });
  it("June year end: the year ending in 2027", () => {
    const y = companyYearForLabel(6, "2026/27");
    expect(y.startIso).toBe("2026-07-01");
    expect(y.endIso).toBe("2027-06-30");
    expect(inCompanyYear("2027-06-30", y)).toBe(true);
    expect(inCompanyYear("2026-06-30", y)).toBe(false);
  });
  it("a date after the year-end month belongs to next year's", () => {
    expect(companyYearFor(6, new Date(2026, 6, 1)).endYear).toBe(2027);
    expect(companyYearFor(6, new Date(2026, 5, 30)).endYear).toBe(2026);
    expect(companyYearFor(12, new Date(2026, 11, 31)).endYear).toBe(2026);
  });
});

describe("company SARS dates (C15)", () => {
  const dates = companySarsDatesFor({
    yearEndMonth: 2,
    hasPayroll: true,
    vatCategory: "B",
    today: new Date(2026, 11, 30),
  });
  const list = dates.map((d) => `${ymd(d.date)} ${d.title}`);

  it("lists the prototype's coming-up dates in order", () => {
    expect(list.slice(0, 6)).toEqual([
      "2027-01-07 Payroll return (EMP201)",
      "2027-01-29 VAT return (VAT201)",
      "2027-02-05 Payroll return (EMP201)",
      "2027-02-26 2nd provisional payment (IRP6)",
      "2027-02-26 Company tax return (ITR14)",
      "2027-02-28 Financial year ends",
    ]);
  });

  it("has the later dates, moved off weekends", () => {
    expect(list).toContain("2027-05-31 Payroll year-end check (EMP501)");
    expect(list).toContain("2027-08-31 1st provisional payment (IRP6)");
    expect(list).toContain("2027-09-30 Top-up payment, if you owe more");
    expect(list).toContain("2027-10-29 Payroll mid-year check (EMP501)"); // 31 Oct 2027 is a Sunday
  });

  it("EMP201 for December says so", () => {
    expect(dates[0].detail).toBe("PAYE, UIF and SDL for December");
  });

  it("no payroll, no VAT: only tax year dates", () => {
    const only = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: false, today: new Date(2026, 11, 30) });
    expect(only.some((d) => /EMP|VAT/.test(d.title))).toBe(false);
  });

  it("June year end: payments 31 Dec and 30 Jun, top-up 6 months after", () => {
    const june = companySarsDatesFor({ yearEndMonth: 6, hasPayroll: false, today: new Date(2026, 6, 1) });
    const t = june.map((d) => `${ymd(d.date)} ${d.title}`);
    expect(t).toContain("2026-12-31 1st provisional payment (IRP6)");
    expect(t).toContain("2027-06-30 2nd provisional payment (IRP6)");
    expect(t).toContain("2026-12-31 Top-up payment, if you owe more");
  });
});

describe("dividends tax due", () => {
  it("December dividend: last business day of January", () => {
    expect(ymd(dividendsTaxDue(new Date(2026, 11, 15)))).toBe("2027-01-29");
  });
});

describe("companySarsDatesFor on turnover tax", () => {
  it("names the two payments and drops the top-up", () => {
    const d = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: false, turnoverTax: true, today: new Date(2026, 11, 3) });
    expect(d.some((x) => x.kind === "topup")).toBe(false);
    expect(d.filter((x) => x.title.includes("turnover tax payment")).length).toBeGreaterThan(0);
    expect(d.some((x) => x.title.includes("IRP6"))).toBe(false);
  });
});

describe("turnover tax return (TT03) and TT02 payments", () => {
  const { TT03_ITR14_NOTE, TT03_TITLE } = jest.requireActual("@/lib/sarsDates");
  const { periodName, provisionalPlan } = jest.requireActual("@/lib/companyFigures");
  const today = new Date(2026, 2, 10);
  const plain = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: false, today });
  const tt = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: false, turnoverTax: true, today });

  it("replaces the ITR14 with the TT03, due on the same date", () => {
    const itr14 = plain.find((x) => x.id === "co-itr14-2026")!;
    const tt03 = tt.find((x) => x.id === "co-tt03-2026")!;
    expect(tt.some((x) => x.id.startsWith("co-itr14-"))).toBe(false);
    expect(tt03.title).toBe(TT03_TITLE);
    expect(ymd(tt03.date)).toBe(ymd(itr14.date));
    expect(tt03.note).toBe(TT03_ITR14_NOTE);
    expect(`${tt03.detail} ${tt03.note}`).not.toMatch(/eFiling/i);
  });

  it("puts the TT02 payments on the last business day of August and February", () => {
    expect(ymd(tt.find((x) => x.id === "co-irp6-1-2027")!.date)).toBe("2026-08-31");
    expect(ymd(tt.find((x) => x.id === "co-irp6-2-2027")!.date)).toBe("2027-02-26");
    expect(tt.find((x) => x.id === "co-irp6-1-2027")!.title).toBe("1st turnover tax payment (TT02)");
  });

  it("keeps the payment ids, so payments already marked as paid still show", () => {
    const ids = (l: typeof tt) => l.filter((x) => x.kind === "payment").map((x) => `${x.id} ${ymd(x.date)}`);
    expect(ids(tt)).toEqual(ids(plain));
    // Paid marks are saved by period; the renamed rows read the same marks.
    const plan = provisionalPlan(10_000, [{ period: 1, amount: 4_000 }, { period: 2, amount: 6_000 }], true);
    expect(plan.first.paid).toBe(4_000);
    expect(plan.second.paid).toBe(6_000);
    expect(periodName(1, true)).toBe("1st turnover tax payment (TT02)");
    expect(periodName(2, true)).toBe("2nd turnover tax payment (TT02)");
  });

  it("changes nothing for a company not on turnover tax", () => {
    const off = companySarsDatesFor({ yearEndMonth: 2, hasPayroll: false, turnoverTax: false, today });
    expect(off).toEqual(plain);
    expect(plain.find((x) => x.id === "co-itr14-2026")!.title).toBe("Company tax return (ITR14)");
    expect(plain.find((x) => x.id === "co-irp6-1-2027")!.title).toBe("1st provisional payment (IRP6)");
    expect(plain.find((x) => x.id === "co-irp6-2-2027")!.title).toBe("2nd provisional payment (IRP6)");
    expect(plain.some((x) => x.kind === "topup")).toBe(true);
    expect(plain.some((x) => x.note)).toBe(false);
    expect(periodName(1, false)).toBe("1st payment");
    expect(periodName(3, false)).toBe("Top-up payment");
  });
});
