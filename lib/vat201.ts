// ─── VAT201 worksheet (Phase 2, L5) ───────────────────────────────────────────
// A company's figures for one VAT period in the field order of the VAT201
// return on eFiling, with SARS's own field numbers and names (SARS guide
// GEN-ELEC-04-G01, revision 11, effective 12 May 2025, checked 30 Dec 2026).
//
// What MyExpense fills in, from the same sums as the VAT screen (C12):
// - Field 1: income where VAT was charged, VAT included.
// - Field 4: the VAT charged on that income, as recorded. SARS works field 4
//   out as field 1 x 15/115; if the recorded VAT differs we say so.
// - Field 14: VAT the company can claim on Equipment & Tools (capital goods,
//   e.g. office equipment and furniture in the guide), plus the VAT on a
//   vehicle bought in the period when the VAT on it was claimed and can be
//   claimed (lib/wearAndTear.ts purchaseVatCanBeClaimed: never cars, SUVs or
//   double cabs). Field 15: VAT it can claim on everything else. Same claim
//   rules as the VAT screen. No item is counted in both fields.
// - Fields 13, 19 and 20 are the totals of the fields above.
// Fields MyExpense doesn't record (zero-rated, exempt, accommodation,
// imports, adjustments) are left blank and marked, never guessed. Income
// without VAT and assets sold in the period are listed so the owner can
// check fields 1A, 2, 2A and 3.
// ─────────────────────────────────────────────────────────────────────────────

import { claimableInputVat, countsTowardVatTurnover, incomeVat, vatInInclusive, type VatExpense, type VatIncome } from "@/lib/vat";
import type { DateRange } from "@/lib/vatPeriod";
import { purchaseVatCanBeClaimed, type VehicleType } from "@/lib/wearAndTear";

export const VAT201_SOURCE = "SARS guide GEN-ELEC-04-G01, revision 11";
export const VAT201_CHECKED = "30 Dec 2026";
/** Expense categories whose VAT goes in field 14 (capital goods). */
export const CAPITAL_GOODS_CATEGORIES = ["Equipment & Tools"];

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Vat201Vehicle {
  label: string;
  vehicleType: VehicleType;
  /** Price paid, VAT included. */
  purchasePrice: number | null;
  vatClaimed: boolean;
  /** YYYY-MM-DD */
  acquiredDate: string | null;
}

/** VAT on a vehicle purchase that goes in field 14 for the period, or 0. */
export function vehiclePurchaseVat(v: Vat201Vehicle, period: DateRange): number {
  if (!v.vatClaimed || !purchaseVatCanBeClaimed(v.vehicleType)) return 0;
  if (!v.acquiredDate || v.purchasePrice == null || v.purchasePrice <= 0) return 0;
  const d = v.acquiredDate.slice(0, 10);
  if (d < period.start.slice(0, 10) || d > period.end.slice(0, 10)) return 0;
  return vatInInclusive(v.purchasePrice);
}

export interface Vat201Input {
  companyName: string;
  vatNumber: string;
  period: DateRange;
  /** "January and February 2027" */
  periodLabel: string;
  /** Income dated in the period. */
  income: (VatIncome & { source?: string | null; category?: string | null; recoupment_vehicle_id?: string | null; amount: number | string })[];
  /** Expenses dated in the period. */
  expenses: (VatExpense & { category: string })[];
  /** The owner’s vehicles. Only those bought in the period with the VAT
   *  claimed (and claimable) count, in field 14. */
  vehicles?: Vat201Vehicle[];
  /** Company assets sold in the period. */
  assetsSold: { name: string; sold_for: number; sold_on: string }[];
  generatedOn: string;
}

export interface Vat201 {
  /** CCYYMM of the last month of the period. */
  taxPeriod: string;
  field1: number;
  field4: number;
  /** field 1 x 15/115, as eFiling works it out. */
  field4Auto: number;
  field13: number;
  field14: number;
  field15: number;
  field19: number;
  /** Positive: pay SARS. Negative: SARS owes the company. */
  field20: number;
  /** Business income with no VAT on it (check fields 2, 2A, 3). */
  incomeWithoutVat: number;
  assetsSold: { name: string; sold_for: number; sold_on: string }[];
  /** Vehicles whose purchase VAT is in field 14. */
  vehiclesBought: { label: string; vat: number }[];
}

export function vat201Figures(input: Vat201Input): Vat201 {
  const withVat = input.income.filter((i) => incomeVat(i) > 0);
  const field1 = round2(withVat.reduce((s, i) => s + Number(i.amount), 0));
  const field4 = round2(withVat.reduce((s, i) => s + incomeVat(i), 0));
  const field4Auto = vatInInclusive(field1);
  let field14 = 0;
  let field15 = 0;
  for (const e of input.expenses) {
    const v = claimableInputVat(e);
    if (v <= 0) continue;
    if (CAPITAL_GOODS_CATEGORIES.includes(e.category)) field14 += v;
    else field15 += v;
  }
  const vehiclesBought = (input.vehicles ?? [])
    .map((v) => ({ label: v.label, vat: vehiclePurchaseVat(v, input.period) }))
    .filter((v) => v.vat > 0);
  for (const v of vehiclesBought) field14 += v.vat;
  field14 = round2(field14);
  field15 = round2(field15);
  const field19 = round2(field14 + field15);
  const incomeWithoutVat = round2(
    input.income.filter((i) => incomeVat(i) <= 0 && countsTowardVatTurnover(i)).reduce((s, i) => s + Number(i.amount), 0),
  );
  return {
    taxPeriod: input.period.end.slice(0, 7).replace("-", ""),
    field1,
    field4,
    field4Auto,
    field13: field4,
    field14,
    field15,
    field19,
    field20: round2(field4 - field19),
    incomeWithoutVat,
    assetsSold: input.assetsSold,
    vehiclesBought,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function vat201HTML(input: Vat201Input, c: { text: string; textSub: string; border: string }): string {
  const f = vat201Figures(input);
  const blank = `<td class="n blank">If it applies</td>`;
  const empty = `<td></td>`;
  const num = (n: number) => `<td class="n">${money(n)}</td>`;
  const out = (no: string, label: string, consideration: string, vatNo: string, vat: string) =>
    `<tr><td class="no">${no}</td><td>${esc(label)}</td>${consideration}<td class="no">${vatNo}</td>${vat}</tr>`;
  const inp = (no: string, label: string, vat: string) => `<tr><td class="no">${no}</td><td>${esc(label)}</td>${vat}</tr>`;

  const notes: string[] = [];
  if (Math.abs(f.field4 - f.field4Auto) >= 1) {
    notes.push(`eFiling works out field 4 as field 1 × 15/115 = ${money(f.field4Auto)}. The VAT on your income entries adds up to ${money(f.field4)}: check the entries that differ.`);
  }
  if (f.incomeWithoutVat > 0) {
    notes.push(`Income with no VAT in this period: ${money(f.incomeWithoutVat)}. If it was zero-rated it goes in field 2 (or 2A if exported); if exempt, field 3.`);
  }
  for (const v of f.vehiclesBought) {
    notes.push(`Field 14 includes ${money(v.vat)} VAT on buying ${v.label}.`);
  }
  for (const a of f.assetsSold) {
    notes.push(`You sold ${a.name} on ${a.sold_on} for ${money(a.sold_for)}. If you charged VAT on it, that amount (VAT included) goes in field 1A, not field 1.`);
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:11.5px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:18px 0 6px}
.sub{color:${c.textSub}} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:6px 4px;text-align:left;vertical-align:top}
th{font-size:10.5px;color:${c.textSub}} .n{text-align:right} .v{text-align:right;font-weight:700}
.no{width:28px;font-weight:700} .blank{color:${c.textSub};font-style:italic} .tot td{font-weight:700}
.foot{margin-top:24px;color:${c.textSub};font-size:10.5px}
</style></head><body>
<h1>VAT201 Worksheet</h1>
<p class="sub">Your figures in the field order of the VAT201 on eFiling.</p>
<h2>Tax Period (CCYYMM) ${f.taxPeriod}</h2>
<table>
<tr><td>Trading or Other Name</td><td class="v">${esc(input.companyName)}</td></tr>
<tr><td>VAT Registration Number</td><td class="v">${esc(input.vatNumber || "")}</td></tr>
<tr><td>Tax Period</td><td class="v">${esc(input.periodLabel)}</td></tr>
</table>
<h2>Calculation of Output Tax (R)</h2>
<table>
<tr><th>Field</th><th>Supply</th><th class="n">Consideration (VAT included)</th><th>Field</th><th class="n">Output tax</th></tr>
${out("1", "Standard rate (excluding capital goods and/or services and accommodation)", num(f.field1), "4", num(f.field4))}
${out("1A", "Standard rate (only capital goods and/or services)", blank, "4A", blank)}
${out("2", "Zero rate (excluding goods exported)", blank, "", empty)}
${out("2A", "Zero rate (only exported goods)", blank, "", empty)}
${out("3", "Exempt and non-supplies", blank, "", empty)}
${out("5", "Supply of accommodation exceeding 28 days (VAT excluded)", blank, "6", blank)}
${out("7", "Supply of accommodation not exceeding 28 days (VAT excluded)", blank, "9", blank)}
${out("10", "Change in use and export of second-hand goods", blank, "11", blank)}
${out("", "Other and imported services", empty, "12", blank)}
<tr class="tot"><td class="no">13</td><td colspan="3">Total Output Tax</td>${num(f.field13)}</tr>
</table>
<h2>Calculation of Input Tax (R)</h2>
<table>
<tr><th>Field</th><th>Input tax</th><th class="n">VAT</th></tr>
${inp("14", "Capital goods and/or services supplied to you", num(f.field14))}
${inp("14A", "Capital goods imported by you", blank)}
${inp("15", "Other goods and/or services supplied to you (not capital goods)", num(f.field15))}
${inp("15A", "Other goods imported by you (not capital goods)", blank)}
${inp("16", "Change in use", blank)}
${inp("17", "Bad debts", blank)}
${inp("18", "Other", blank)}
<tr class="tot"><td class="no">19</td><td>Total Input Tax</td>${num(f.field19)}</tr>
</table>
<h2>Amount Payable / Refundable (R)</h2>
<table><tr class="tot"><td class="no">20</td><td>VAT Payable /Refundable (Total A - Total B)</td><td class="n">${f.field20 < 0 ? "-" : ""}${money(Math.abs(f.field20))}</td></tr></table>
<p class="sub">A minus sign in field 20 means SARS owes you. Field 14 is the VAT on Equipment &amp; Tools; move anything that isn't a long-term asset to field 15. Totals cover only the fields filled in here. Keep a valid tax invoice for every amount in fields 14 to 18.</p>
${notes.length ? `<h2>Check before you submit</h2>${notes.map((n) => `<p class="sub">${esc(n)}</p>`).join("")}` : ""}
<p class="foot">${esc(input.companyName)} · ${esc(input.vatNumber || "")} · Prepared with MyExpense from your records on ${esc(input.generatedOn)}. Not issued by SARS. Page 1 of 1</p>
</body></html>`;
}
