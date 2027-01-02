// ─── Payroll returns (Phase 2, C16) ───────────────────────────────────────────
// What a company owes SARS each month on its payroll (the EMP201), and the
// twice-yearly payroll check (the EMP501). The owner types each staff
// member's gross pay for the month; MyExpense works out PAYE, UIF and SDL.
// If the owner types the PAYE from their payroll, that is used instead.
//
// Rules, checked on the SARS pages on 30 Dec 2026:
// - PAYE: the year's tax tables (lib/taxRules.ts) on the pay times 12, less
//   the primary rebate, divided by 12. An estimate: it leaves out the age
//   rebates, medical aid credits and retirement fund contributions.
// - UIF: 1% from the employee plus 1% from the employer, on pay up to
//   R17 712 a month (SARS UIF page: "As from 1 June 2021, the maximum
//   earnings ceiling is R17 712 per month").
// - SDL: 1% of the payroll, when the employer expects to pay more than
//   R500 000 in salaries over the next 12 months (SARS SDL page). We take
//   the month's payroll times 12 as that expectation.
// - EMP201 (SARS "EMP 201 Completion" page): Payroll Liability = PAYE + SDL
//   + UIF. ETI Utilised can't be more than ETI Brought Forward plus ETI
//   Calculated, nor more than the PAYE. ETI Carry Forward = Brought Forward
//   + Calculated - Utilised. Brought forward is always 0 in March (period
//   03) and September (period 09). PAYE Payable = PAYE Liability - ETI
//   Utilised.
// - EMP501 (SARS guide EMP-GEN-02-G01, revision 22): interim for March to
//   August, by 31 October; annual for March to February, by 31 May. Per
//   month: PAYE, SDL and UIF liability, total monthly liability and
//   payments. Due By/To You = declared liability - ETI utilised - payments.
// ─────────────────────────────────────────────────────────────────────────────

import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";
import { computeGrossTax, TAX_DATA_BY_YEAR, taxDataForYear } from "@/lib/taxRules";
import { monthlyAdditionalMedicalCredit, monthlyMedicalCredit, payeBase, sdlBase, uifBase, type PayLineParts } from "@/lib/payLineParts";

export const UIF_CEILING_MONTH = 17712;
export const UIF_RATE = 0.01;
export const SDL_RATE = 0.01;
export const SDL_THRESHOLD = 500000;
export const MAX_PAY_LINES = 200;

export const PAYROLL_SOURCE = "SARS PAYE, UIF and SDL pages";
export const EMP201_SOURCE = "SARS EMP201 completion page";
export const EMP501_SOURCE = "SARS guide EMP-GEN-02-G01, revision 22";
export const PAYROLL_CHECKED = "30 Dec 2026";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface YearMonth {
  year: number;
  /** 1 to 12 */
  month: number;
}

export const monthName = (m: number) => MONTHS[m - 1];
export const ymLabel = (ym: YearMonth) => `${MONTHS[ym.month - 1]} ${ym.year}`;
/** The first of the month, as stored in payroll_months.month. */
export const ymIso = (ym: YearMonth) => `${ym.year}-${String(ym.month).padStart(2, "0")}-01`;
export const ymFromIso = (iso: string): YearMonth => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) });
export const ymShift = ({ year, month }: YearMonth, by: number): YearMonth => {
  const i = year * 12 + (month - 1) + by;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
};
export const ymEqual = (a: YearMonth, b: YearMonth) => a.year === b.year && a.month === b.month;

/** The PAYE tax year a month falls in, e.g. "2026/27" for March 2026 to Feb 2027. */
export function payeYearOf({ year, month }: YearMonth): string {
  const start = month >= 3 ? year : year - 1;
  return `${start}/${String(start + 1).slice(-2)}`;
}

/** The EMP201 for a month is due by the 7th of the next month. */
export function emp201Due(ym: YearMonth): Date {
  const next = ymShift(ym, 1);
  return lastBusinessDayOnOrBefore(new Date(next.year, next.month - 1, 7));
}

/** The month whose EMP201 is due next: last month until its due date has
 *  passed, then this month. */
export function emp201MonthFor(today: Date = new Date()): YearMonth {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const last = ymShift({ year: day.getFullYear(), month: day.getMonth() + 1 }, -1);
  return day <= emp201Due(last) ? last : ymShift(last, 1);
}

/** Estimated PAYE for one month's pay, from the tables for `payeYear`. */
export function payeForPay(monthlyPay: number, payeYear: string, ageGroup?: 65 | 75 | null): number {
  if (!(monthlyPay > 0)) return 0;
  const { brackets, rebates } = taxDataForYear(payeYear);
  // 65 or older in the tax year: the secondary rebate too; 75 or older: also the tertiary.
  const rebate = rebates.primary + (ageGroup ? rebates.secondary : 0) + (ageGroup === 75 ? rebates.tertiary : 0);
  const yearly = computeGrossTax(monthlyPay * 12, brackets) - rebate;
  return yearly > 0 ? round2(yearly / 12) : 0;
}

/** PAYE estimate for one person's month with their pay details: tax on the
 *  taxed pay, less the medical aid credit, never below zero. */
export function linePaye(gross: number, p: PayLineParts | null | undefined, payeYear: string): number {
  const credits = monthlyMedicalCredit(p, payeYear) + monthlyAdditionalMedicalCredit(p, payeYear);
  return Math.max(0, round2(payeForPay(payeBase(gross, p, payeYear), payeYear, p?.ageGroup) - credits));
}

/** UIF for one person, employee and employer together. */
export function uifForPay(monthlyPay: number): number {
  if (!(monthlyPay > 0)) return 0;
  return round2(Math.min(monthlyPay, UIF_CEILING_MONTH) * UIF_RATE * 2);
}

export interface PayrollFigures {
  gross: number;
  staff: number;
  /** Our PAYE estimate from the tables. */
  payeEstimate: number;
  /** What goes on the EMP201: the owner's PAYE if typed, else the estimate. */
  paye: number;
  payeFromPayroll: boolean;
  uif: number;
  sdl: number;
  sdlApplies: boolean;
  /** Payroll Liability: PAYE + SDL + UIF. */
  liability: number;
  payeYear: string;
  /** The tax tables actually used. Differs from payeYear when that year's
   *  tables aren't in the app yet. */
  tablesYear: string;
}

/** The month's PAYE, UIF and SDL from each person's gross pay, and their pay
 *  details (same order as lines) when given. */
export function payrollFigures(
  ym: YearMonth,
  lines: number[],
  payeOverride: number | null = null,
  parts: (PayLineParts | null | undefined)[] = [],
): PayrollFigures {
  const kept = lines.map((n, i) => ({ n, p: parts[i] ?? null })).filter((l) => Number.isFinite(l.n) && l.n > 0);
  const pay = kept.map((l) => l.n);
  const payeYear = payeYearOf(ym);
  const tablesYear = TAX_DATA_BY_YEAR[payeYear]
    ? payeYear
    : Object.keys(TAX_DATA_BY_YEAR).sort().reverse()[0];
  const gross = round2(pay.reduce((s, n) => s + n, 0));
  const payeEstimate = round2(kept.reduce((s, l) => s + linePaye(l.n, l.p, payeYear), 0));
  const payeFromPayroll = payeOverride != null && Number.isFinite(payeOverride) && payeOverride >= 0;
  const paye = payeFromPayroll ? round2(payeOverride!) : payeEstimate;
  const uif = round2(kept.reduce((s, l) => s + uifForPay(uifBase(l.n, l.p)), 0));
  // SDL is on pay plus taxable benefits, less allowed retirement contributions.
  const leviable = round2(kept.reduce((s, l) => s + sdlBase(l.n, l.p, payeYear), 0));
  const sdlApplies = leviable * 12 > SDL_THRESHOLD;
  const sdl = sdlApplies ? round2(leviable * SDL_RATE) : 0;
  return {
    gross,
    staff: pay.length,
    payeEstimate,
    paye,
    payeFromPayroll,
    uif,
    sdl,
    sdlApplies,
    liability: round2(paye + uif + sdl),
    payeYear,
    tablesYear,
  };
}

export interface Emp201Totals {
  payeLiability: number;
  sdlLiability: number;
  uifLiability: number;
  payrollLiability: number;
  etiBroughtForward: number;
  etiCalculated: number;
  etiUtilised: number;
  etiCarryForward: number;
  payePayable: number;
  sdlPayable: number;
  uifPayable: number;
  totalPayable: number;
}

/** ETI brought forward is always 0 for March and September. */
export const etiResetsIn = (ym: YearMonth) => ym.month === 3 || ym.month === 9;

/** The EMP201 payment section, from the month's liabilities and ETI. */
export function emp201Totals(
  ym: YearMonth,
  f: { paye: number; uif: number; sdl: number },
  eti: { calculated: number; broughtForward: number },
): Emp201Totals {
  const bf = etiResetsIn(ym) ? 0 : Math.max(0, round2(eti.broughtForward));
  const calc = Math.max(0, round2(eti.calculated));
  const utilised = round2(Math.min(bf + calc, f.paye));
  const payePayable = round2(f.paye - utilised);
  return {
    payeLiability: round2(f.paye),
    sdlLiability: round2(f.sdl),
    uifLiability: round2(f.uif),
    payrollLiability: round2(f.paye + f.sdl + f.uif),
    etiBroughtForward: bf,
    etiCalculated: calc,
    etiUtilised: utilised,
    etiCarryForward: round2(bf + calc - utilised),
    payePayable,
    sdlPayable: round2(f.sdl),
    uifPayable: round2(f.uif),
    totalPayable: round2(payePayable + f.sdl + f.uif),
  };
}

// ─── EMP501 ──────────────────────────────────────────────────────────────────

export type Emp501Kind = "interim" | "annual";

export interface Emp501Period {
  kind: Emp501Kind;
  /** Calendar year the PAYE year ends in (February). */
  endYear: number;
  /** Period of Reconciliation, CCYYMM: 08 for interim, 02 for annual. */
  code: string;
  months: YearMonth[];
  due: Date;
  /** "March to August 2026" or "March 2026 to February 2027". */
  label: string;
  /** When SARS opened submissions, if SARS has announced it. */
  opens: Date | null;
}

// Submission windows SARS has announced. Later ones are added once SARS
// publishes them. Sources: SARS news "Employer annual reconciliation EMP501
// 1 April to 31 May 2026" and "PAYE interim filing season opens today 21
// September 2026", checked 30 Dec 2026.
const ANNOUNCED_OPENS: Record<string, string> = {
  "annual-2026": "2026-04-01",
  "interim-2027": "2026-09-21",
};

/** The interim and annual EMP501 for the PAYE year ending February `endYear`. */
export function emp501Periods(endYear: number): Emp501Period[] {
  const start = endYear - 1;
  const months = (n: number) => Array.from({ length: n }, (_, i) => ymShift({ year: start, month: 3 }, i));
  const opens = (k: string) => (ANNOUNCED_OPENS[k] ? new Date(`${ANNOUNCED_OPENS[k]}T00:00:00`) : null);
  return [
    {
      kind: "interim",
      endYear,
      code: `${start}08`,
      months: months(6),
      due: lastBusinessDayOnOrBefore(new Date(start, 9, 31)),
      label: `March to August ${start}`,
      opens: opens(`interim-${endYear}`),
    },
    {
      kind: "annual",
      endYear,
      code: `${endYear}02`,
      months: months(12),
      due: lastBusinessDayOnOrBefore(new Date(endYear, 4, 31)),
      label: `March ${start} to February ${endYear}`,
      opens: opens(`annual-${endYear}`),
    },
  ];
}

/** The PAYE year to show on the year-end tab: the one that just ended
 *  until its annual EMP501 is due (end of May), then the current one. */
export function emp501YearFor(today: Date = new Date()): number {
  const y = today.getFullYear();
  return today.getMonth() + 1 <= 5 ? y : y + 1;
}

export interface Emp501MonthRow {
  ym: YearMonth;
  entered: boolean;
  paye: number;
  sdl: number;
  uif: number;
  total: number;
  etiUtilised: number;
  paid: number | null;
  paidOn: string | null;
}

export interface Emp501Summary {
  period: Emp501Period;
  rows: Emp501MonthRow[];
  paye: number;
  sdl: number;
  uif: number;
  total: number;
  etiUtilised: number;
  payments: number;
  /** Declared liability - ETI utilised - payments. Positive: still owed. */
  dueByYou: number;
  missing: YearMonth[];
  unpaid: YearMonth[];
}

export interface StoredPayrollMonth {
  month: string;
  paye: number;
  uif: number;
  sdl: number;
  eti_utilised: number;
  amount_paid: number | null;
  paid_on: string | null;
}

/** The EMP501 financial particulars, month by month, from saved months. */
export function emp501Summary(period: Emp501Period, saved: StoredPayrollMonth[]): Emp501Summary {
  const byMonth = new Map(saved.map((s) => [s.month.slice(0, 7), s]));
  const rows: Emp501MonthRow[] = period.months.map((ym) => {
    const s = byMonth.get(ymIso(ym).slice(0, 7));
    if (!s) return { ym, entered: false, paye: 0, sdl: 0, uif: 0, total: 0, etiUtilised: 0, paid: null, paidOn: null };
    return {
      ym,
      entered: true,
      paye: s.paye,
      sdl: s.sdl,
      uif: s.uif,
      total: round2(s.paye + s.sdl + s.uif),
      etiUtilised: s.eti_utilised,
      paid: s.amount_paid,
      paidOn: s.paid_on,
    };
  });
  const sum = (k: "paye" | "sdl" | "uif" | "total" | "etiUtilised") => round2(rows.reduce((t, r) => t + r[k], 0));
  const payments = round2(rows.reduce((t, r) => t + (r.paid ?? 0), 0));
  const total = sum("total");
  const etiUtilised = sum("etiUtilised");
  return {
    period,
    rows,
    paye: sum("paye"),
    sdl: sum("sdl"),
    uif: sum("uif"),
    total,
    etiUtilised,
    payments,
    dueByYou: round2(total - etiUtilised - payments),
    missing: rows.filter((r) => !r.entered).map((r) => r.ym),
    unpaid: rows.filter((r) => r.entered && r.paidOn == null).map((r) => r.ym),
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const csv = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** EMP501 summary as CSV: the financial particulars month by month. */
export function emp501Csv(s: Emp501Summary, companyName: string, generatedOn: string): string {
  const lines = [
    ["EMP501 summary", companyName].map(csv).join(","),
    ["Period of Reconciliation", s.period.code].map(csv).join(","),
    ["Months", s.period.label].map(csv).join(","),
    "",
    ["Month", "PAYE Liability", "SDL Liability", "UIF Liability", "Total Monthly Liability", "ETI Utilised", "Payments", "Date paid"].map(csv).join(","),
    ...s.rows.map((r) =>
      (r.entered
        ? [ymLabel(r.ym), r.paye.toFixed(2), r.sdl.toFixed(2), r.uif.toFixed(2), r.total.toFixed(2), r.etiUtilised.toFixed(2), r.paid == null ? "" : r.paid.toFixed(2), r.paidOn ?? "Not marked as paid"]
        : [ymLabel(r.ym), "", "", "", "", "", "", "Not entered in MyExpense"]
      ).map(csv).join(","),
    ),
    ["Annual Total", s.paye.toFixed(2), s.sdl.toFixed(2), s.uif.toFixed(2), s.total.toFixed(2), s.etiUtilised.toFixed(2), s.payments.toFixed(2), ""].map(csv).join(","),
    "",
    [s.dueByYou >= 0 ? "Due By You" : "Due To You", Math.abs(s.dueByYou).toFixed(2)].map(csv).join(","),
    "",
    csv(`Prepared with MyExpense from your records on ${generatedOn}. Not issued by SARS.`),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

/** EMP501 summary as a one-page PDF, in the order of the EMP501 financial particulars. */
export function emp501HTML(
  s: Emp501Summary,
  companyName: string,
  generatedOn: string,
  c: { text: string; textSub: string; border: string },
): string {
  const row = (r: Emp501MonthRow) =>
    r.entered
      ? `<tr><td>${esc(ymLabel(r.ym))}</td><td class="n">${money(r.paye)}</td><td class="n">${money(r.sdl)}</td><td class="n">${money(r.uif)}</td><td class="n">${money(r.total)}</td><td class="n">${money(r.etiUtilised)}</td><td class="n">${r.paid == null ? `<span class="blank">Not marked as paid</span>` : money(r.paid)}</td></tr>`
      : `<tr><td>${esc(ymLabel(r.ym))}</td><td class="blank" colspan="6">Not entered in MyExpense</td></tr>`;
  const warn = [
    s.missing.length ? `${s.missing.length} month${s.missing.length === 1 ? " isn't" : "s aren't"} entered: ${s.missing.map(ymLabel).join(", ")}.` : "",
    s.unpaid.length ? `${s.unpaid.length} month${s.unpaid.length === 1 ? " isn't" : "s aren't"} marked as paid: ${s.unpaid.map(ymLabel).join(", ")}.` : "",
  ].filter(Boolean);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:11.5px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:20px 0 6px}
.sub{color:${c.textSub}} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:6px 4px;text-align:left;vertical-align:top}
th{font-size:10.5px;color:${c.textSub}} .n{text-align:right} .v{text-align:right;font-weight:700}
.blank{color:${c.textSub};font-style:italic} .tot td{font-weight:700} .foot{margin-top:26px;color:${c.textSub};font-size:10.5px}
</style></head><body>
<h1>EMP501 Summary</h1>
<p class="sub">Your monthly payroll figures in the order of the EMP501 Financial Particulars, to match against SARS.</p>
<table>
<tr><td>Trading Name</td><td class="v">${esc(companyName)}</td></tr>
<tr><td>Period of Reconciliation</td><td class="v">${s.period.code}</td></tr>
<tr><td>Months</td><td class="v">${esc(s.period.label)}</td></tr>
</table>
<h2>Financial Particulars (R)</h2>
<table>
<tr><th>Month</th><th class="n">PAYE Liability</th><th class="n">SDL Liability</th><th class="n">UIF Liability</th><th class="n">Total Monthly Liability</th><th class="n">ETI Utilised</th><th class="n">Payments</th></tr>
${s.rows.map(row).join("")}
<tr class="tot"><td>Annual Total</td><td class="n">${money(s.paye)}</td><td class="n">${money(s.sdl)}</td><td class="n">${money(s.uif)}</td><td class="n">${money(s.total)}</td><td class="n">${money(s.etiUtilised)}</td><td class="n">${money(s.payments)}</td></tr>
</table>
<h2>Due By/To You (R)</h2>
<table><tr><td>${s.dueByYou >= 0 ? "Due By You" : "Due To You"}</td><td class="v">${money(Math.abs(s.dueByYou))}</td></tr></table>
<p class="sub">Declared liability, less ETI utilised, less payments. SARS prepopulates its own figures: check each month against them and against your IRP5s.</p>
${warn.length ? `<p class="sub">${esc(warn.join(" "))}</p>` : ""}
<p class="foot">${esc(companyName)} · Prepared with MyExpense from your records on ${esc(generatedOn)}. Not issued by SARS. Page 1 of 1</p>
</body></html>`;
}
