jest.mock("@/lib/supabase", () => ({ supabase: { from: jest.fn(), auth: { getSession: jest.fn(), onAuthStateChange: jest.fn() } } }));
jest.mock("expo-print", () => ({ printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

import {
  buildTt03,
  onTurnoverTaxFor,
  taxYearEnd,
  taxYearEndYear,
  tt02DueDates,
  tt03Csv,
  tt03HTML,
  turnoverTaxWorking,
  turnoverYear,
} from "@/lib/tt03";
import type { SalesSummary } from "@/lib/turnoverPersonal";
import { buildITR12HTML } from "@/services/pdfExportService";
import type { Expense } from "@/types/database";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const sales = (o: Partial<SalesSummary> = {}): SalesSummary => ({
  sales: 1_240_000, professional: 99_200, professionalShare: 0.08, untagged: 0, ...o,
});

describe("turnover tax year state", () => {
  it("ends the tax year on the last day of February", () => {
    expect(ymd(taxYearEnd("2026/27"))).toBe("2027-02-28");
    expect(ymd(taxYearEnd("2027/28"))).toBe("2028-02-29");
    expect(taxYearEndYear("2026/27")).toBe(2027);
  });

  it("is on turnover tax when registered by the year end", () => {
    expect(onTurnoverTaxFor("2026-03-01", "2026/27")).toBe(true);
    expect(onTurnoverTaxFor("2027-02-28", "2026/27")).toBe(true);
    // A future date: registered from the next tax year only.
    expect(onTurnoverTaxFor("2027-03-01", "2026/27")).toBe(false);
    expect(onTurnoverTaxFor("2027-03-01", "2027/28")).toBe(true);
    expect(onTurnoverTaxFor(null, "2026/27")).toBe(false);
  });

  it("moves TT02 dates back to the business day before", () => {
    const due = tt02DueDates("2026/27");
    expect(ymd(due[1])).toBe("2026-08-31"); // a Monday
    expect(ymd(due[2])).toBe("2027-02-26"); // 28 Feb 2027 is a Sunday
  });
});

describe("turnover tax figure and payments", () => {
  it("works out the tax on SARS's table and says how", () => {
    const y = turnoverYear("2026/27", sales(), []);
    expect(y.tax).toBe(9_300);
    expect(turnoverTaxWorking(1_240_000)).toBe("R 3 500 + 2% of the amount above R 950 000");
    expect(turnoverTaxWorking(700_000)).toBe("1% of the amount above R 600 000");
    expect(turnoverTaxWorking(500_000)).toBeNull();
  });

  it("splits the TT02 payments and counts what is paid", () => {
    const y = turnoverYear("2026/27", sales(), [{ period: 1, amount: 4_000 }]);
    expect(y.plan?.first.estimate).toBe(4_650);
    expect(y.plan?.second.estimate).toBe(5_300);
    expect(y.plan?.paidSoFar).toBe(4_000);
    expect(y.stillToPay).toBe(5_300);
  });

  it("gives no figure for a year without rates or over the limit", () => {
    expect(turnoverYear("2027/28", sales(), []).tax).toBeNull();
    expect(turnoverYear("2027/28", sales(), []).ratesKnown).toBe(false);
    expect(turnoverYear("2026/27", sales({ sales: 2_400_000 }), []).tax).toBeNull();
  });
});

describe("TT03 worksheet", () => {
  const w = buildTt03({
    year: turnoverYear("2026/27", sales(), [{ period: 1, amount: 4_000 }]),
    name: "Test Person",
    taxNumber: null,
    inPartnership: false,
    otherTaxableIncome: false,
  });

  it("follows the TT03 field names and leaves untracked lines blank", () => {
    const labels = w.calculation.map((l) => l.label);
    expect(labels[0]).toBe("Type of Business");
    expect(labels).toContain("Less: Government grants");
    expect(w.calculation.find((l) => l.label === "Taxable turnover")?.value).toEqual({ kind: "rands", value: 1_240_000 });
    expect(w.calculation.find((l) => l.label === "Less: Government grants")?.value.kind).toBe("blank");
    expect(w.calculation.find((l) => l.label.startsWith("Are you in receipt"))?.value).toEqual({ kind: "text", value: "N" });
    expect(w.yearOfAssessment).toBe("2027");
  });

  it("asks for the partnership share only for a partnership", () => {
    const p = buildTt03({ year: turnoverYear("2026/27", sales(), []), name: null, taxNumber: null, inPartnership: true, otherTaxableIncome: true });
    expect(p.calculation[0].value).toEqual({ kind: "text", value: "Partnership" });
    expect(p.calculation[1].value.kind).toBe("blank");
  });

  it("makes a CSV and a PDF that say they are not from SARS", () => {
    const csv = tt03Csv(w, "31 December 2026");
    expect(csv.split("\n")[0]).toBe("Section,Field,Value");
    expect(csv).toContain("Still to pay,5300");
    expect(csv).toContain("Not issued by SARS");
    const html = tt03HTML(w, "31 December 2026", { text: "#000", textSub: "#666", border: "#ddd" });
    expect(html).toContain("TT03 Worksheet");
    expect(html).toContain("1 240 000");
    expect(html).toContain("Not issued by SARS");
  });
});

describe("ITR12 pack on turnover tax", () => {
  const e = (o: Partial<Expense>): Expense => ({
    id: Math.random().toString(), user_id: "u", vendor: "Vendor", amount: 100, currency: "ZAR",
    category: "Bank Charges", itr12_code: null, tax_year: "2026/27", expense_date: "2026-04-01",
    is_deductible: true, vat_amount: null, notes: null, receipt_url: null, storage_path: null,
    ocr_raw: null, created_at: "", updated_at: "", ...o,
  });
  const html = (turnoverTax: boolean) =>
    buildITR12HTML({
      profile: { full_name: "Test User", tax_number: null, work_type: null, vat_registered: false, vat_number: null },
      taxYear: "2026/27",
      expenses: [e({ category: "Bank Charges", amount: 1_234 })],
      income: [{ amount: 50_000, source: "Client work", category: "Freelance" }],
      homeOfficeSetup: null,
      includeVAT: false, includePersonal: false, summaryOnly: false, taxLiabilityEstimate: null,
      turnoverTax,
    });

  it("leaves business income and expenses out, with a note", () => {
    const on = html(true);
    expect(on).toContain("registered for turnover tax");
    expect(on).not.toContain("50 000");
    expect(on).not.toContain("1 234");
    const off = html(false);
    expect(off).not.toContain("registered for turnover tax");
    expect(off).toMatch(/50[\s\u00a0,]?000/);
    expect(on).not.toMatch(/50[\s\u00a0,]?000/);
    expect(on).not.toMatch(/1[\s\u00a0,]?234/);
  });
});
