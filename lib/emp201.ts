// ─── EMP201 worksheet (Phase 2, L6) ───────────────────────────────────────────
// A one-page worksheet in the order of the EMP201 Monthly Employer
// Declaration on eFiling, filled from the young staff incentive list (D7).
// Only the ETI section is filled for now: PAYE, SDL and UIF come from the
// payroll itself and stay blank until payroll lands (C16, part 5). Shared as
// a PDF by services/emp201Service.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { etiForMonth, type EtiEmployee } from "@/lib/eti";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface Emp201Input {
  companyName: string;
  year: number;
  /** 1 to 12 */
  month: number;
  employees: EtiEmployee[];
  generatedOn: string;
}

export interface Emp201Row {
  name: string;
  monthsEmployed: number;
  period: string;
  hours: number;
  pay: number;
  eti: number;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const money = (n: number) =>
  `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Employees who qualify this month, with their incentive, and the total. */
export function emp201Rows(input: Emp201Input): { rows: Emp201Row[]; total: number } {
  const rows: Emp201Row[] = [];
  let total = 0;
  for (const e of input.employees) {
    const r = etiForMonth(e, input.year, input.month);
    if (!r.qualifies) continue;
    rows.push({
      name: e.full_name,
      monthsEmployed: r.monthsEmployed,
      period: r.period === "first" ? "First 12 months" : "Months 13 to 24",
      hours: e.hours_a_month,
      pay: e.monthly_pay,
      eti: r.amount,
    });
    total += r.amount;
  }
  return { rows, total: Math.round(total * 100) / 100 };
}

export function emp201HTML(input: Emp201Input, c: { text: string; textSub: string; border: string }): string {
  const { rows, total } = emp201Rows(input);
  const period = `${input.year}${String(input.month).padStart(2, "0")}`;
  const blank = `<td class="v blank">From your payroll</td>`;
  const line = (label: string, value: string) => `<tr><td>${esc(label)}</td>${value}</tr>`;
  const val = (v: string) => `<td class="v">${esc(v)}</td>`;

  const table = rows.length
    ? `<table class="list"><tr><th>Employee</th><th>Employment period</th><th>Hours</th><th>Monthly pay</th><th>ETI</th></tr>${rows
        .map(
          (r) =>
            `<tr><td>${esc(r.name)}</td><td>${esc(r.period)} (month ${r.monthsEmployed})</td><td>${r.hours}</td><td>${money(r.pay)}</td><td>${money(r.eti)}</td></tr>`,
        )
        .join("")}</table>`
    : `<p class="sub">No one on your list qualifies for ${MONTHS[input.month - 1]} ${input.year}.</p>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:12px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:22px 0 6px}
.sub{color:${c.textSub}} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:7px 4px;text-align:left;vertical-align:top}
.v{text-align:right;font-weight:600} .blank{color:${c.textSub};font-weight:400;font-style:italic}
.list th{font-size:11px;color:${c.textSub}} .foot{margin-top:28px;color:${c.textSub};font-size:11px}
</style></head><body>
<h1>EMP201 worksheet</h1>
<p class="sub">Your payroll figures in the order of the EMP201 Monthly Employer Declaration on eFiling.</p>
<h2>Period and employer details</h2>
<table>
${line("Period", val(`${MONTHS[input.month - 1]} ${input.year} (${period})`))}
${line("Trading or Other Name", val(input.companyName))}
${line("PAYE Reference Number", blank)}
${line("SDL Reference Number", blank)}
${line("UIF Reference Number", blank)}
</table>
<h2>1. Payroll Tax Calculation</h2>
<table>
${line("PAYE", blank)}
${line("SDL", blank)}
${line("UIF", blank)}
${line("Payroll Liability", blank)}
</table>
<h2>2. ETI Calculation</h2>
<table>
${line("ETI Brought Forward", blank)}
${line("ETI Calculated", val(money(total)))}
${line("ETI Utilised", blank)}
</table>
<h2>3. Total Payable</h2>
<table>${line("Total Payable", blank)}</table>
<h2>Employment tax incentive (ETI)</h2>
<table>${line("Are you claiming ETI this month? (Y/N)", val(total > 0 ? "Y" : "N"))}</table>
<h2>ETI for each employee</h2>
<p class="sub">Not part of the EMP201. Keep it with your payroll records: SARS can ask how the ETI was worked out.</p>
${table}
<p class="foot">Prepared with MyExpense from your records on ${esc(input.generatedOn)}. Not issued by SARS. ETI from the SARS employment tax incentive guide.</p>
</body></html>`;
}
