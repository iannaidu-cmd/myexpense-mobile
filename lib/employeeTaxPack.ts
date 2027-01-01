// ─── Employee tax pack (Phase 2, B8 / download L2) ────────────────────────────
// What an employee needs for their ITR12, gathered for one tax year: the
// estimate, income and tax from their IRP5s, the travel claim, deductions and
// side income. Pure: services/employeeTaxPackService.ts loads the figures,
// the Reports tab shows them and these builders make the PDF and CSV.
//
// Codes: only the IRP5 source codes the app already reads from the
// certificate (3701/3702/3703 travel allowance, 4001 pension, 4102 PAYE).
// Everything else uses the ITR12 field name only.
// ─────────────────────────────────────────────────────────────────────────────

import type { TravelClaim } from "@/lib/travelCheck";

export interface PackIRP5 {
  employer: string;
  gross: number;
  paye: number;
  pension: number;
  allowanceCode: "3701" | "3702" | "3703" | null;
  allowance: number;
  /** Bonus, commission, other allowances and benefits. */
  other?: number;
  /** Company car benefit (3802). */
  car?: number;
}

export interface EmployeeTaxPack {
  taxYear: string;
  name: string | null;
  taxNumber: string | null;
  irp5s: PackIRP5[];
  totalPay: number;
  totalPaye: number;
  /** Travel allowance per IRP5 code, codes with an amount only. */
  allowances: { code: "3701" | "3702" | "3703"; amount: number }[];
  /** Null when they can't claim travel this year (or haven't done the check). */
  travel: TravelClaim | null;
  deductions: {
    retirementFromWork: number;
    ownRA: number;
    medicalCredit: number;
    homeOffice: number;
    donations: number;
    foreignExempt: number;
  };
  /** Null unless "I also earn on the side" is on. */
  sideIncome: { income: number; expenses: number } | null;
  /** Positive: may owe SARS. Negative: SARS may owe them. Null: no estimate yet. */
  estimate: number | null;
}

/** Nothing at all to show for the year. Without an IRP5 the pack still shows
 *  deductions, travel and side income already logged, with a prompt to add it. */
export function packIsEmpty(p: EmployeeTaxPack): boolean {
  const d = p.deductions;
  const anyDeduction = d.retirementFromWork + d.ownRA + d.medicalCredit + d.homeOffice + d.donations + d.foreignExempt > 0;
  const anySide = !!p.sideIncome && (p.sideIncome.income > 0 || p.sideIncome.expenses > 0);
  return p.irp5s.length === 0 && !anyDeduction && !p.travel && !anySide;
}

export function packTotals(irp5s: PackIRP5[]) {
  const allowanceByCode = new Map<"3701" | "3702" | "3703", number>();
  for (const r of irp5s) {
    if (r.allowanceCode && r.allowance > 0) {
      allowanceByCode.set(r.allowanceCode, (allowanceByCode.get(r.allowanceCode) ?? 0) + r.allowance);
    }
  }
  return {
    totalPay: irp5s.reduce((t, r) => t + r.gross + (r.other ?? 0) + (r.car ?? 0), 0),
    totalPaye: irp5s.reduce((t, r) => t + r.paye, 0),
    retirementFromWork: irp5s.reduce((t, r) => t + r.pension, 0),
    allowances: (["3701", "3702", "3703"] as const)
      .filter((c) => allowanceByCode.has(c))
      .map((code) => ({ code, amount: allowanceByCode.get(code)! })),
  };
}

const ALLOWANCE_LABEL: Record<"3701" | "3702" | "3703", string> = {
  "3701": "Travel allowance",
  "3702": "Travel reimbursement",
  "3703": "Travel reimbursement, not taxed",
};

export const rands = (n: number) =>
  `${n < 0 ? "-" : ""}R ${Math.round(Math.abs(n)).toLocaleString("en-ZA")}`;

export const percent = (share: number) => `${Math.round(share * 100)}%`;

/** The estimate's headline, as on Home. */
export function estimateLabel(estimate: number): string {
  return estimate > 0 ? "You may owe SARS" : "SARS may owe you";
}

/** Rows shared by the PDF and CSV: [section, field, code, amount]. */
export function packRows(p: EmployeeTaxPack): [string, string, string, number][] {
  const rows: [string, string, string, number][] = [];
  for (const r of p.irp5s) {
    rows.push(["Income and tax", `Salary, ${r.employer}`, "3601", r.gross]);
    if ((r.other ?? 0) > 0) rows.push(["Income and tax", `Bonus, commission and benefits, ${r.employer}`, "", r.other!]);
    if ((r.car ?? 0) > 0) rows.push(["Income and tax", `Company car benefit, ${r.employer}`, "3802", r.car!]);
    rows.push(["Income and tax", `Tax taken off (PAYE), ${r.employer}`, "4102", r.paye]);
    if (r.pension > 0) rows.push(["Income and tax", `Pension or provident fund, ${r.employer}`, "4001", r.pension]);
  }
  for (const a of p.allowances) rows.push(["Income and tax", ALLOWANCE_LABEL[a.code], a.code, a.amount]);
  if (p.travel) {
    rows.push(["Travel", "Work km", "", p.travel.workKm]);
    rows.push(["Travel", "Km on the odometer", "", p.travel.totalKm]);
    rows.push(["Travel", "Car running costs", "", p.travel.carCosts]);
    rows.push(["Travel", "Wear and tear", "", p.travel.wearAndTear]);
    rows.push(["Travel", "Travel claim (actual costs)", "", p.travel.claim]);
  }
  const d = p.deductions;
  if (d.retirementFromWork + d.ownRA > 0) rows.push(["Deductions", "Retirement fund contributions", "", d.retirementFromWork + d.ownRA]);
  if (d.medicalCredit > 0) rows.push(["Deductions", "Medical scheme fees tax credit", "", d.medicalCredit]);
  if (d.homeOffice > 0) rows.push(["Deductions", "Home office expenses", "", d.homeOffice]);
  if (d.donations > 0) rows.push(["Deductions", "Donations (section 18A)", "", d.donations]);
  if (d.foreignExempt > 0) rows.push(["Deductions", "Foreign employment income that may be tax-free", "", d.foreignExempt]);
  if (p.sideIncome) {
    rows.push(["Side income", "Income", "", p.sideIncome.income]);
    rows.push(["Side income", "Expenses", "", p.sideIncome.expenses]);
  }
  return rows;
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function employeeTaxPackCSV(p: EmployeeTaxPack): string {
  const lines: (string | number)[][] = [
    ["MyExpense tax pack", `Tax year ${p.taxYear}`],
    [],
    ["Section", "Field", "IRP5 code", "Amount (R)"],
    ...packRows(p).map(([s, f, c, a]) => [s, f, c, Math.round(a * 100) / 100]),
  ];
  if (p.estimate != null) {
    lines.push([], ["Estimate", estimateLabel(p.estimate), "", Math.round(Math.abs(p.estimate) * 100) / 100]);
  }
  return lines.map((l) => l.map(csvCell).join(",")).join("\r\n");
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Colours come from the caller (tokens), so this file stays free of RN imports. */
export function employeeTaxPackHTML(
  p: EmployeeTaxPack,
  c: { text: string; textSub: string; border: string; primary: string },
  generatedOn: string,
): string {
  const sections = new Map<string, [string, string, number][]>();
  for (const [s, f, code, a] of packRows(p)) {
    if (!sections.has(s)) sections.set(s, []);
    sections.get(s)!.push([f, code, a]);
  }
  const isKm = (field: string) => field === "Work km" || field === "Km on the odometer";
  const tables = [...sections.entries()]
    .map(
      ([title, rows]) => `
      <h2>${esc(title)}</h2>
      <table>
        <thead><tr><th>Field</th><th>IRP5 code</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${rows
            .map(
              ([f, code, a]) =>
                `<tr><td>${esc(f)}</td><td>${esc(code)}</td><td class="num">${
                  isKm(f) ? `${Math.round(a).toLocaleString("en-ZA")} km` : esc(rands(a))
                }</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>`,
    )
    .join("");
  const travelNote = p.travel
    ? `<p class="note">Work share ${p.travel.workShare != null ? percent(p.travel.workShare) : "not known yet (add your odometer readings)"}.
       ${p.travel.capped && p.travel.cap != null ? `Capped at your taxable travel allowance of ${esc(rands(p.travel.cap))}.` : ""}
       ${p.travel.isEstimate ? "Estimate: your last odometer reading is from before the tax year ended." : ""}</p>`
    : "";
  const carNote = p.irp5s.some((r) => (r.car ?? 0) > 0)
    ? `<p class="note">Company car: if you kept a logbook of work trips, SARS can lower the car benefit. Add the logbook figures on eFiling.</p>`
    : "";
  const sideNote = p.sideIncome
    ? `<p class="note">Side income is not taxed through PAYE, so SARS usually treats you as a provisional taxpayer.</p>`
    : "";

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
  body { font-family: -apple-system, Roboto, Helvetica, Arial, sans-serif; color: ${c.text}; padding: 28px; font-size: 12px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 14px; margin: 22px 0 8px; }
  .sub { color: ${c.textSub}; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; color: ${c.textSub}; font-weight: 600; border-bottom: 1px solid ${c.border}; padding: 6px 4px; }
  td { border-bottom: 1px solid ${c.border}; padding: 7px 4px; }
  .num { text-align: right; white-space: nowrap; }
  .estimate { border: 1px solid ${c.border}; padding: 12px 14px; margin: 8px 0 4px; }
  .estimate strong { font-size: 18px; color: ${c.primary}; }
  .note { color: ${c.textSub}; margin: 6px 0 0; }
  footer { color: ${c.textSub}; margin-top: 28px; font-size: 11px; }
</style></head>
<body>
  <h1>Your tax pack</h1>
  <p class="sub">Tax year ${esc(p.taxYear)} · for your ITR12${p.name ? ` · ${esc(p.name)}` : ""}${p.taxNumber ? ` · Tax number ${esc(p.taxNumber)}` : ""}</p>
  ${
    p.estimate != null
      ? `<div class="estimate">${esc(estimateLabel(p.estimate))}: <strong>${esc(rands(Math.abs(p.estimate)))}</strong><div class="note">Estimate, worked out from everything below.</div></div>`
      : ""
  }
  ${tables}
  ${travelNote}
  ${carNote}
  ${sideNote}
  <footer>Your IRP5 figures are filled in on your ITR12 by SARS; check they match. Keep your logbook and proof of costs for five years. Made with MyExpense on ${esc(generatedOn)}.</footer>
</body></html>`;
}
