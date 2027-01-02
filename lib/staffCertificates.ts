// ─── Staff tax certificates (Phase 2, SARS coverage) ─────────────────────────
// At year end an employer gives each staff member a tax certificate and sends
// the same figures to SARS with the annual EMP501: an IRP5 when tax (PAYE)
// was taken off, or an IT3(a) when none was. This works out each person's
// figures for the PAYE year from the saved monthly payroll.
//
// Each month stores the pay lines (pay_lines) and, since this change, the
// name on each line (pay_line_names). People are matched across months by
// name, ignoring case and spaces at the ends. Lines saved without a name are
// counted as unnamed so the owner can go back and add names.
//
// Month totals are split between the people on that month's payroll so the
// certificates always add up to the EMP501:
// - PAYE: in proportion to each person's PAYE estimate from the tax tables
//   (the same split the estimate itself uses), or to gross pay when no one
//   reaches the tax threshold.
// - UIF: in proportion to each person's UIF (1% + 1%, up to the ceiling).
// - SDL: in proportion to gross pay.
//
// IRP5/IT3(a) source codes used (SARS source code list):
// 3601 taxable income (salary), 4102 PAYE, 4141 UIF (employee and employer),
// 4142 SDL, 4149 total of PAYE, SDL and UIF. Each line's pay details
// (pay_line_parts, lib/payLineParts.ts) add bonus, commission, overtime,
// travel allowance, benefits and pension, annuity and medical aid codes.
// ─────────────────────────────────────────────────────────────────────────────

import { payeForPay, payeYearOf, uifForPay, ymFromIso, ymLabel, type YearMonth } from "@/lib/payroll";
import { CODE_LABEL, INCOME_CODES, PART_CODES, partCodes, payeBase, sdlBase, type PartCode, type PayLineParts } from "@/lib/payLineParts";

export const CERTIFICATE_SOURCE = "SARS IRP5 source codes and EMP501 guide";
export const CERTIFICATE_CHECKED = "1 Jan 2027";
// The codes are the same ones the employee side of MyExpense reads off an
// IRP5 (app/add-irp5-income.tsx): 3601, 4102 and 4141.

export interface CertificateMonth {
  month: string;
  pay_lines: number[];
  pay_line_names?: string[] | null;
  pay_line_parts?: (PayLineParts | null)[] | null;
  paye: number;
  uif: number;
  sdl: number;
}

export interface PayrollPerson {
  id?: string;
  full_name: string;
  id_number: string | null;
  tax_number: string | null;
}

export type CertificateKind = "IRP5" | "IT3(a)";

export interface StaffCertificate {
  key: string;
  name: string;
  kind: CertificateKind;
  /** Months in the year this person was paid, oldest first. */
  months: YearMonth[];
  /** All cash pay for the year (3601 plus bonus, commission, overtime and travel allowance). */
  gross: number;
  /** Amounts by SARS code, from the pay details. 3601 is salary only. */
  codes: Record<PartCode, number>;
  /** 4102 */
  paye: number;
  /** 4141: employee and employer together. */
  uif: number;
  /** 4142 */
  sdl: number;
  /** 4149: PAYE + SDL + UIF. */
  total: number;
  idNumber: string | null;
  taxNumber: string | null;
  /** Plain-language things to sort out before the certificate is issued. */
  missing: string[];
}

export interface CertificateYear {
  endYear: number;
  people: StaffCertificate[];
  /** Pay saved without a name. */
  unnamed: { months: YearMonth[]; gross: number; lines: number };
  gross: number;
  paye: number;
  uif: number;
  sdl: number;
  total: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The key used to match a name across months and to payroll_people. */
export const personKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Splits `total` in proportion to `weights`, to the cent, adding to exactly `total`. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (!(total > 0) || sum <= 0) return weights.map(() => 0);
  const cents = Math.round(total * 100);
  const raw = weights.map((w) => ((w > 0 ? w : 0) / sum) * cents);
  const out = raw.map(Math.floor);
  let left = cents - out.reduce((s, n) => s + n, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i] += 1;
  return out.map((c) => c / 100);
}

/** SA ID numbers are 13 digits; a passport number is 6 to 20 letters or digits. */
export const idNumberOk = (v: string) => /^[A-Za-z0-9]{6,20}$/.test(v.trim());
/** SARS income tax numbers are 10 digits. */
export const taxNumberOk = (v: string) => /^[0-9]{10}$/.test(v.trim());

/** Each person's certificate figures for the PAYE year ending February `endYear`. */
export function certificateYear(endYear: number, months: CertificateMonth[], people: PayrollPerson[] = []): CertificateYear {
  const from = `${endYear - 1}-03`;
  const to = `${endYear}-02`;
  const inYear = months
    .filter((m) => m.month.slice(0, 7) >= from && m.month.slice(0, 7) <= to)
    .sort((a, b) => a.month.localeCompare(b.month));
  const details = new Map(people.map((p) => [personKey(p.full_name), p]));

  type Acc = { name: string; months: YearMonth[]; gross: number; paye: number; uif: number; sdl: number; codes: Record<PartCode, number> };
  const noCodes = () => Object.fromEntries(PART_CODES.map((c) => [c, 0])) as Record<PartCode, number>;
  const acc = new Map<string, Acc>();
  const unnamed = { months: [] as YearMonth[], gross: 0, lines: 0 };

  for (const m of inYear) {
    const ym = ymFromIso(m.month);
    const names = m.pay_line_names ?? [];
    const parts = m.pay_line_parts ?? [];
    const lines = m.pay_lines.map((g, i) => ({ g: Number(g), name: (names[i] ?? "").trim(), p: parts[i] ?? null })).filter((l) => l.g > 0);
    if (!lines.length) continue;
    const payeYear = payeYearOf(ym);
    const estimates = lines.map((l) => payeForPay(payeBase(l.g, l.p, payeYear), payeYear));
    const payeWeights = estimates.some((e) => e > 0) ? estimates : lines.map((l) => l.g);
    const paye = allocate(m.paye, payeWeights);
    const uif = allocate(m.uif, lines.map((l) => uifForPay(l.g)));
    const sdl = allocate(m.sdl, lines.map((l) => sdlBase(l.g, l.p)));

    lines.forEach((l, i) => {
      if (!l.name) {
        unnamed.gross = round2(unnamed.gross + l.g);
        unnamed.lines += 1;
        if (!unnamed.months.some((x) => x.year === ym.year && x.month === ym.month)) unnamed.months.push(ym);
        return;
      }
      const key = personKey(l.name);
      const a = acc.get(key) ?? { name: l.name.replace(/\s+/g, " "), months: [], gross: 0, paye: 0, uif: 0, sdl: 0, codes: noCodes() };
      const lc = partCodes(l.g, l.p);
      for (const c of PART_CODES) a.codes[c] = round2(a.codes[c] + lc[c]);
      if (!a.months.some((x) => x.year === ym.year && x.month === ym.month)) a.months.push(ym);
      a.gross = round2(a.gross + l.g);
      a.paye = round2(a.paye + paye[i]);
      a.uif = round2(a.uif + uif[i]);
      a.sdl = round2(a.sdl + sdl[i]);
      acc.set(key, a);
    });
  }

  const list: StaffCertificate[] = [...acc.entries()]
    .map(([key, a]) => {
      const p = details.get(key);
      const idNumber = p?.id_number?.trim() || null;
      const taxNumber = p?.tax_number?.trim() || null;
      const kind: CertificateKind = a.paye > 0 ? "IRP5" : "IT3(a)";
      const missing: string[] = [];
      if (!idNumber) missing.push("ID or passport number");
      if (!taxNumber) missing.push("tax number");
      return {
        key,
        name: p?.full_name?.trim() || a.name,
        kind,
        months: a.months,
        gross: a.gross,
        codes: a.codes,
        paye: a.paye,
        uif: a.uif,
        sdl: a.sdl,
        total: round2(a.paye + a.uif + a.sdl),
        idNumber,
        taxNumber,
        missing,
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));

  const sum = (k: "gross" | "paye" | "uif" | "sdl" | "total") => round2(list.reduce((s, c) => s + c[k], 0));
  return {
    endYear,
    people: list,
    unnamed,
    gross: sum("gross"),
    paye: sum("paye"),
    uif: sum("uif"),
    sdl: sum("sdl"),
    total: sum("total"),
  };
}

/** "March to August 2026", or the single month. */
export function monthsLabel(months: YearMonth[]): string {
  if (!months.length) return "";
  const first = months[0];
  const last = months[months.length - 1];
  return months.length === 1 ? ymLabel(first) : `${ymLabel(first)} to ${ymLabel(last)}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const csv = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The codes with an amount for anyone this year; 3601 always. */
export const codesUsed = (y: CertificateYear): PartCode[] =>
  PART_CODES.filter((c) => c === "3601" || y.people.some((p) => p.codes[c] > 0));

/** All the certificates as one CSV, one row per person, with the SARS codes. */
export function certificatesCsv(y: CertificateYear, companyName: string, generatedOn: string): string {
  const used = codesUsed(y);
  const codeTotal = (c: PartCode) => round2(y.people.reduce((s, p) => s + p.codes[c], 0));
  const head = ["Name", "Certificate", "ID or passport number", "Tax number", "Months paid", ...used.map((c) => `${c} ${CODE_LABEL[c]}`), "4102 PAYE", "4141 UIF", "4142 SDL", "4149 Total"];
  const lines = [
    ["Staff tax certificates", companyName].map(csv).join(","),
    ["Tax year", `March ${y.endYear - 1} to February ${y.endYear}`].map(csv).join(","),
    "",
    head.map(csv).join(","),
    ...y.people.map((c) =>
      [c.name, c.kind, c.idNumber ?? "", c.taxNumber ?? "", monthsLabel(c.months), ...used.map((k) => c.codes[k].toFixed(2)), c.paye.toFixed(2), c.uif.toFixed(2), c.sdl.toFixed(2), c.total.toFixed(2)]
        .map(csv)
        .join(","),
    ),
    ["Total", "", "", "", "", ...used.map((k) => codeTotal(k).toFixed(2)), y.paye.toFixed(2), y.uif.toFixed(2), y.sdl.toFixed(2), y.total.toFixed(2)].map(csv).join(","),
    ...(y.unnamed.lines ? ["", csv(`Pay without a name: ${y.unnamed.gross.toFixed(2)} in ${monthsLabel(y.unnamed.months)}. Add names to those months so it goes on the right certificate.`)] : []),
    "",
    csv(`Prepared with MyExpense from your payroll on ${generatedOn}. Not issued by SARS. Issue the certificates through e@syFile or your payroll software.`),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

/** One page per person, with the SARS codes, for the owner to check and copy. */
export function certificatesHTML(
  y: CertificateYear,
  companyName: string,
  generatedOn: string,
  c: { text: string; textSub: string; border: string },
): string {
  const row = (p: StaffCertificate, c: PartCode) =>
    c === "3601" || p.codes[c] > 0 ? `<tr><td>${c}</td><td>${esc(CODE_LABEL[c])}</td><td class="n">${money(p.codes[c])}</td></tr>` : "";
  const page = (p: StaffCertificate, i: number) => `
<section${i > 0 ? ' class="brk"' : ""}>
<h1>${p.kind} figures: ${esc(p.name)}</h1>
<p class="sub">${esc(companyName)} · Tax year March ${y.endYear - 1} to February ${y.endYear}</p>
<table>
<tr><td>Employee</td><td class="v">${esc(p.name)}</td></tr>
<tr><td>ID or passport number</td><td class="v">${p.idNumber ? esc(p.idNumber) : '<span class="blank">Not added</span>'}</td></tr>
<tr><td>Income tax number</td><td class="v">${p.taxNumber ? esc(p.taxNumber) : '<span class="blank">Not added</span>'}</td></tr>
<tr><td>Months paid</td><td class="v">${esc(monthsLabel(p.months))}</td></tr>
</table>
<h2>Income (R)</h2>
<table><tr><th>Code</th><th>Description</th><th class="n">Amount</th></tr>
${INCOME_CODES.map((c) => row(p, c)).join("")}</table>
<h2>Deductions and contributions (R)</h2>
<table><tr><th>Code</th><th>Description</th><th class="n">Amount</th></tr>
${PART_CODES.filter((c) => !INCOME_CODES.includes(c)).map((c) => row(p, c)).join("")}
<tr><td>4102</td><td>PAYE</td><td class="n">${money(p.paye)}</td></tr>
<tr><td>4141</td><td>UIF (employee and employer)</td><td class="n">${money(p.uif)}</td></tr>
<tr><td>4142</td><td>SDL</td><td class="n">${money(p.sdl)}</td></tr>
<tr class="tot"><td>4149</td><td>Total PAYE, SDL and UIF</td><td class="n">${money(p.total)}</td></tr></table>
${p.kind === "IT3(a)" ? `<p class="sub">No tax was taken off, so this is an IT3(a). SARS asks for the reason, usually that the pay was below the tax threshold.</p>` : ""}
${p.missing.length ? `<p class="sub">Still needed: ${esc(p.missing.join(" and "))}.</p>` : ""}
<p class="foot">Prepared with MyExpense from your payroll on ${esc(generatedOn)}. Not issued by SARS. Issue the certificate through e@syFile or your payroll software.</p>
</section>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:11.5px;margin:28px}
h1{font-size:19px;margin:0 0 4px} h2{font-size:13px;margin:18px 0 6px}
.sub{color:${c.textSub}} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:6px 4px;text-align:left;vertical-align:top}
th{font-size:10.5px;color:${c.textSub}} .n{text-align:right} .v{text-align:right;font-weight:700}
.blank{color:${c.textSub};font-style:italic} .tot td{font-weight:700} .foot{margin-top:22px;color:${c.textSub};font-size:10.5px}
.brk{page-break-before:always}
</style></head><body>
${y.people.map(page).join("")}
</body></html>`;
}
