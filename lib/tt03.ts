// ─── Turnover tax for a person: the year's state and the TT03 worksheet ──────
// Phase 2, F3 and download L4.
//
// A tax year is on turnover tax when SARS's registration date (saved from the
// person's SARS letter on the F2 screens) is on or before the last day of
// that tax year. The date can be in the future: a business that applies now
// is registered from the next 1 March.
//
// TT02 interim payments (SARS turnover tax guide TT-GEN-01-G01, checked
// 31 Dec 2026): the 1st is half the year's estimated turnover tax, due by
// 31 August; the 2nd is the year's estimate less the 1st, due by the last day
// of February. A date on a weekend or public holiday moves to the business
// day before.
//
// TT03 worksheet: the person's figures in the order of the sole proprietor
// section of the SARS TT03 Turnover Tax Return, with SARS's field names. The
// TT03 has field names only, no field codes. Lines MyExpense does not track
// (asset sales, turnover outside South Africa, grants, amounts already taxed,
// refunds) are left for the person to fill in, never guessed.
// ─────────────────────────────────────────────────────────────────────────────

import { turnoverTaxEstimate } from "@/lib/companyTax";
import { provisionalPlan, type ProvisionalPlan } from "@/lib/companyFigures";
import { yearOfAssessment } from "@/lib/itr12Summary";
import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";
import { lastDayOfFeb } from "@/lib/sarsDates";
import {
  TURNOVER_PROFESSIONAL_SHARE,
  TURNOVER_TAX_BRACKETS,
  TURNOVER_TAX_RATES_YEAR,
} from "@/lib/taxRules";
import type { SalesSummary } from "@/lib/turnoverPersonal";

export const TT03_SOURCE = "SARS TT03 Turnover Tax Return and guide TT-GEN-01-G01";
export const TT03_CHECKED = "31 Dec 2026";

const startYearOf = (taxYear: string) => Number(taxYear.slice(0, 4));
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Last day of the tax year: the end of February. "2026/27" → 28 Feb 2027. */
export function taxYearEnd(taxYear: string): Date {
  return lastDayOfFeb(startYearOf(taxYear) + 1);
}

/** The calendar year the tax year ends in, as provisional_payments stores it. */
export function taxYearEndYear(taxYear: string): number {
  return startYearOf(taxYear) + 1;
}

/** True when SARS's registration date falls on or before the year's end. */
export function onTurnoverTaxFor(registeredOn: string | null | undefined, taxYear: string): boolean {
  if (!registeredOn) return false;
  return registeredOn.slice(0, 10) <= iso(taxYearEnd(taxYear));
}

/** When the two TT02 payments for the tax year are due. */
export function tt02DueDates(taxYear: string): { 1: Date; 2: Date } {
  const start = startYearOf(taxYear);
  return {
    1: lastBusinessDayOnOrBefore(new Date(start, 7, 31)),
    2: lastBusinessDayOnOrBefore(lastDayOfFeb(start + 1)),
  };
}

/** How the tax on an amount is worked out on SARS's table, in words:
 *  "R 3 500 + 2% of the amount above R 950 000". Null on the 0% band. */
export function turnoverTaxWorking(turnover: number): string | null {
  let lower = 0;
  for (const b of TURNOVER_TAX_BRACKETS) {
    if (turnover <= b.limit) {
      if (b.rate === 0) return null;
      const pct = `${Math.round(b.rate * 100)}% of the amount above R ${money(lower)}`;
      return b.base > 0 ? `R ${money(b.base)} + ${pct}` : pct;
    }
    lower = b.limit;
  }
  return null;
}

export interface TurnoverYear {
  taxYear: string;
  sales: SalesSummary;
  /** 50% of what business items sold for this year (Sixth Schedule para 6). */
  capitalReceipts: number;
  /** Sales plus capitalReceipts: what turnover tax is worked out on. */
  taxableTurnover: number;
  /** False when MyExpense has no turnover tax table for this year. */
  ratesKnown: boolean;
  /** Turnover tax on the sales. Null when the rates aren't known or the
   *  sales are over the R2.3 million limit. */
  tax: number | null;
  plan: ProvisionalPlan | null;
  /** Year's turnover tax less the TT02 payments marked as paid. */
  stillToPay: number | null;
}

/** The year's turnover tax and payments, from the person's own records. */
export function turnoverYear(
  taxYear: string,
  sales: SalesSummary,
  paid: { period: number; amount: number }[],
  capitalReceipts = 0,
): TurnoverYear {
  const ratesKnown = taxYear === TURNOVER_TAX_RATES_YEAR;
  const taxableTurnover = sales.sales + Math.max(0, capitalReceipts);
  const tax = ratesKnown ? turnoverTaxEstimate(taxableTurnover) : null;
  // Two TT02 payments and no top-up: what's left is paid on assessment.
  const interim = paid.filter((p) => p.period === 1 || p.period === 2);
  const plan = tax == null ? null : provisionalPlan(tax, interim, false);
  return {
    taxYear,
    sales,
    capitalReceipts: Math.max(0, capitalReceipts),
    taxableTurnover,
    ratesKnown,
    tax,
    plan,
    stillToPay: tax == null || !plan ? null : Math.max(Math.round(tax - plan.paidSoFar), 0),
  };
}

// ── The worksheet ───────────────────────────────────────────────────────────

export type Tt03Value =
  | { kind: "rands"; value: number }
  | { kind: "text"; value: string }
  | { kind: "blank"; hint: string };

export interface Tt03Line {
  label: string;
  value: Tt03Value;
  total?: boolean;
}

export interface Tt03Worksheet {
  yearOfAssessment: string;
  taxpayer: Tt03Line[];
  calculation: Tt03Line[];
  /** Not on the TT03: the estimate and the TT02 payments. */
  estimate: Tt03Line[];
  notes: string[];
  name: string | null;
  taxNumber: string | null;
}

export interface Tt03Input {
  year: TurnoverYear;
  name: string | null;
  taxNumber: string | null;
  inPartnership: boolean;
  /** Salary, interest, rent or other income on normal income tax. */
  otherTaxableIncome: boolean;
}

const rands = (n: number): Tt03Value => ({ kind: "rands", value: Math.round(n) });
const text = (s: string): Tt03Value => ({ kind: "text", value: s });
const blank = (hint: string): Tt03Value => ({ kind: "blank", hint });

export function buildTt03(i: Tt03Input): Tt03Worksheet {
  const { year } = i;
  const s = year.sales;
  const calculation: Tt03Line[] = [
    { label: "Type of Business", value: text(i.inPartnership ? "Partnership" : "Sole proprietor") },
  ];
  if (i.inPartnership) {
    calculation.push({
      label: "If partnership, state taxpayer's share of the partnership profit as a percentage",
      value: blank("From your partnership agreement"),
    });
  }
  calculation.push(
    { label: "Are you in receipt of any taxable income other than trading income?", value: text(i.otherTaxableIncome ? "Y" : "N") },
    {
      label: "Amounts received from business activities excluding investment income and capital receipts (e.g. sale of business assets)",
      value: rands(s.sales),
    },
    {
      label: "Add: 50% of sale of business assets",
      value: year.capitalReceipts > 0 ? rands(year.capitalReceipts) : blank("Fill in if you sold business assets"),
    },
    { label: "Less: Turnover from business activities carried on outside South Africa", value: blank("Fill in if any") },
    { label: "Less: Government grants", value: blank("Fill in if any") },
    { label: "Less: Amounts previously subjected to income tax", value: blank("Fill in if any") },
    { label: "Less: Refunds paid or received in respect of goods and services", value: blank("Fill in if any") },
    { label: "Taxable turnover", value: rands(year.taxableTurnover), total: true },
    { label: 'Amount received from rendering "Professional services"', value: rands(s.professional) },
  );

  const estimate: Tt03Line[] = [];
  const notes: string[] = [];
  if (year.tax != null && year.plan) {
    const working = turnoverTaxWorking(year.taxableTurnover);
    const on = money(year.taxableTurnover);
    estimate.push(
      { label: working ? `Turnover tax on R ${on}: ${working}` : `Turnover tax on R ${on}`, value: rands(year.tax) },
      { label: "Interim payments made (TT02)", value: rands(year.plan.paidSoFar) },
      { label: "Still to pay", value: rands(year.stillToPay ?? 0), total: true },
    );
    notes.push("Rates from the SARS turnover tax table for this year.");
  } else if (!year.ratesKnown) {
    notes.push(`MyExpense has the turnover tax rates for ${TURNOVER_TAX_RATES_YEAR} only, so this worksheet has no turnover tax figure for ${year.taxYear}.`);
  } else {
    notes.push("Your sales are over the turnover tax limit, so there is no turnover tax figure. Speak to SARS or a tax practitioner.");
  }
  if (s.professionalShare != null) {
    const pct = Math.round(s.professionalShare * 100);
    const limit = Math.round(TURNOVER_PROFESSIONAL_SHARE * 100);
    notes.push(
      s.professionalShare > TURNOVER_PROFESSIONAL_SHARE
        ? `Professional services are ${pct}% of turnover, above the ${limit}% limit. You may no longer qualify for turnover tax.`
        : `Professional services are ${pct}% of turnover, below the ${limit}% limit.`,
    );
  }
  if (s.untagged > 0) {
    notes.push(
      `${s.untagged} ${s.untagged === 1 ? "payment is" : "payments are"} not marked as professional services or not. The professional services figure counts only the payments you marked.`,
    );
  }
  notes.push("If you fill in any of the blank lines, work out the taxable turnover again.");
  notes.push("Keep your records for five years from the date SARS receives the return.");

  return {
    yearOfAssessment: yearOfAssessment(year.taxYear),
    taxpayer: [
      { label: "Turnover tax ref no.", value: blank("From your SARS registration letter") },
      { label: "Year of assessment", value: text(yearOfAssessment(year.taxYear)) },
      { label: "Type", value: text("Individual") },
    ],
    calculation,
    estimate,
    notes,
    name: i.name,
    taxNumber: i.taxNumber,
  };
}

// ── CSV and PDF ─────────────────────────────────────────────────────────────

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const csvValue = (v: Tt03Value) => (v.kind === "rands" ? String(v.value) : v.kind === "text" ? v.value : "");

export function tt03Csv(w: Tt03Worksheet, generatedOn: string): string {
  const rows: string[][] = [["Section", "Field", "Value"]];
  for (const l of w.taxpayer) rows.push(["Taxpayer Information", l.label, csvValue(l.value)]);
  for (const l of w.calculation) rows.push(["Turnover Tax Calculation", l.label, csvValue(l.value)]);
  for (const l of w.estimate) rows.push(["Not on the TT03: turnover tax for the year (R)", l.label, csvValue(l.value)]);
  rows.push(["", `Prepared with MyExpense from your records on ${generatedOn}. Not issued by SARS.`, ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function money(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function tt03HTML(w: Tt03Worksheet, generatedOn: string, c: { text: string; textSub: string; border: string }): string {
  const cell = (v: Tt03Value) =>
    v.kind === "rands"
      ? `<td class="v">${money(v.value)}</td>`
      : v.kind === "text"
        ? `<td class="v">${esc(v.value)}</td>`
        : `<td class="v blank">${esc(v.hint)}</td>`;
  const table = (lines: Tt03Line[]) =>
    `<table>${lines.map((l) => `<tr${l.total ? ' class="t"' : ""}><td>${esc(l.label)}</td>${cell(l.value)}</tr>`).join("")}</table>`;
  const who = [w.name, w.taxNumber].filter(Boolean).map((s) => esc(s as string)).join(" · ");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:11.5px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:20px 0 6px}
.sub{color:${c.textSub};margin:2px 0} table{width:100%;border-collapse:collapse}
td{border-bottom:1px solid ${c.border};padding:6px 4px;text-align:left;vertical-align:top}
.v{text-align:right;font-weight:600;white-space:nowrap} .blank{color:${c.textSub};font-weight:400;font-style:italic}
.t td{font-weight:700} .foot{margin-top:24px;color:${c.textSub};font-size:10px}
</style></head><body>
<h1>TT03 Worksheet</h1>
<p class="sub">Your figures in the order of the TT03 Turnover Tax Return, with SARS's field names.</p>
<p class="sub">Year of assessment ${esc(w.yearOfAssessment)}</p>
<h2>Taxpayer Information</h2>
${table(w.taxpayer)}
<h2>Turnover Tax Calculation</h2>
${table(w.calculation)}
${w.estimate.length ? `<h2>Not on the TT03: turnover tax for the year (R)</h2>${table(w.estimate)}` : ""}
${w.notes.map((n) => `<p class="sub">${esc(n)}</p>`).join("")}
<p class="sub">Field names from the ${esc(TT03_SOURCE)}, checked ${esc(TT03_CHECKED)}.</p>
<p class="foot">${who ? `${who} · ` : ""}Prepared with MyExpense from your records on ${esc(generatedOn)}. Not issued by SARS. Page 1 of 1</p>
</body></html>`;
}
