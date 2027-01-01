// ─── EMP201 worksheet (Phase 2, L6) ───────────────────────────────────────────
// A one-page worksheet in the order of the EMP201 Monthly Employer
// Declaration on eFiling, with SARS's own field names (SARS "EMP 201
// Completion" page, checked 30 Dec 2026). Filled from the month's payroll
// (C16, lib/payroll.ts) when the owner has entered it, and from the young
// staff incentive list (D7) when the company keeps one. Anything MyExpense
// doesn't have is left blank and says where it comes from. Shared as a PDF
// by services/emp201Service.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { etiForMonth, type EtiEmployee } from "@/lib/eti";
import { emp201Totals, type Emp201Totals, type PayrollFigures } from "@/lib/payroll";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface Emp201Input {
  companyName: string;
  year: number;
  /** 1 to 12 */
  month: number;
  /** The young staff incentive list; null when the company doesn't keep one. */
  employees: EtiEmployee[] | null;
  generatedOn: string;
  /** The month's payroll (C16), when entered. */
  payroll?: PayrollFigures | null;
  /** ETI carried forward from last month's EMP201 (C16). */
  etiBroughtForward?: number;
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
export function emp201Rows(input: Pick<Emp201Input, "employees" | "year" | "month">): { rows: Emp201Row[]; total: number } {
  const rows: Emp201Row[] = [];
  let total = 0;
  for (const e of input.employees ?? []) {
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

/** The EMP201 payment section for the input, or null without payroll. */
export function emp201TotalsFor(input: Emp201Input): Emp201Totals | null {
  if (!input.payroll) return null;
  const { total } = emp201Rows(input);
  return emp201Totals(
    { year: input.year, month: input.month },
    input.payroll,
    { calculated: input.employees ? total : 0, broughtForward: input.etiBroughtForward ?? 0 },
  );
}

export function emp201HTML(input: Emp201Input, c: { text: string; textSub: string; border: string }): string {
  const { rows, total } = emp201Rows(input);
  const t = emp201TotalsFor(input);
  const hasList = input.employees != null;
  const period = `${input.year}${String(input.month).padStart(2, "0")}`;
  const monthName = `${MONTHS[input.month - 1]} ${input.year}`;
  const blank = (where: string) => `<td class="v blank">${esc(where)}</td>`;
  const fromPayroll = blank("From your payroll");
  const prefilled = blank("Filled in by SARS on eFiling");
  const line = (label: string, value: string) => `<tr><td>${esc(label)}</td>${value}</tr>`;
  const val = (n: number) => `<td class="v">${esc(money(n))}</td>`;
  const etiCalc = hasList ? val(total) : blank("From your ETI records");

  const table = !hasList
    ? ""
    : rows.length
      ? `<table class="list"><tr><th>Employee</th><th>Employment period</th><th>Hours</th><th>Monthly pay</th><th>ETI</th></tr>${rows
          .map(
            (r) =>
              `<tr><td>${esc(r.name)}</td><td>${esc(r.period)} (month ${r.monthsEmployed})</td><td>${r.hours}</td><td>${money(r.pay)}</td><td>${money(r.eti)}</td></tr>`,
          )
          .join("")}</table>`
      : input.employees!.length
        ? `<p class="sub">No one on your list qualifies for ${monthName}.</p>`
        : `<p class="sub">No one is on your young staff incentive list in MyExpense, so no ETI is included. If you claim ETI, add it on eFiling.</p>`;

  const p = input.payroll;
  const basis = p
    ? `PAYE ${p.payeFromPayroll ? "as entered from your payroll" : `estimated from the ${p.tablesYear} SARS tax tables`}, for ${p.staff} staff on a payroll of ${money(p.gross)}. UIF is 1% from staff and 1% from the employer, on pay up to R 17 712 a month. ${p.sdlApplies ? "SDL is 1% of the payroll, as the employer expects to pay more than R 500 000 in salaries over the next 12 months." : "No SDL: the employer doesn't expect to pay more than R 500 000 in salaries over the next 12 months."}`
    : "";

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:12px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:22px 0 6px}
.sub{color:${c.textSub}} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:7px 4px;text-align:left;vertical-align:top}
.v{text-align:right;font-weight:600} .blank{color:${c.textSub};font-weight:400;font-style:italic}
.list th{font-size:11px;color:${c.textSub}} .foot{margin-top:28px;color:${c.textSub};font-size:11px}
</style></head><body>
<h1>EMP201 Worksheet</h1>
<p class="sub">Your payroll figures in the order of the EMP201 Monthly Employer Declaration on eFiling.</p>
<h2>Period ${esc(monthName)} (${period})</h2>
<h2>Employer Details</h2>
<table>
${line("Trading or Other Name", `<td class="v">${esc(input.companyName)}</td>`)}
${line("PAYE Ref No.", prefilled)}
${line("SDL Ref No.", prefilled)}
${line("UIF Ref No.", prefilled)}
</table>
<h2>Payment Details: 1. Payroll Tax Calculation</h2>
<table>
${line("PAYE Liability", t ? val(t.payeLiability) : fromPayroll)}
${line("SDL Liability", t ? val(t.sdlLiability) : fromPayroll)}
${line("UIF Liability", t ? val(t.uifLiability) : fromPayroll)}
${line("Payroll Liability", t ? val(t.payrollLiability) : fromPayroll)}
</table>
<h2>2. ETI Calculation</h2>
<table>
${line("ETI Brought Forward", t ? val(t.etiBroughtForward) : blank("From your last EMP201"))}
${line("ETI Calculated", etiCalc)}
${line("ETI Utilised", t && hasList ? val(t.etiUtilised) : blank("Up to your PAYE Liability"))}
</table>
<h2>3. Total Payable</h2>
<table>
${line("PAYE Payable", t && hasList ? val(t.payePayable) : t ? blank("PAYE Liability less ETI Utilised") : fromPayroll)}
${line("SDL Payable", t ? val(t.sdlPayable) : fromPayroll)}
${line("UIF Payable", t ? val(t.uifPayable) : fromPayroll)}
${line("Penalty & Interest", blank("From your Employer Statement of Account (EMPSA)"))}
${line("Total Payable", t && hasList ? val(t.totalPayable) : blank("Worked out by eFiling"))}
</table>
<h2>Employment Tax Incentive (ETI)</h2>
<table>${line("Employment Tax Incentive (ETI) Y/N", hasList ? `<td class="v">${total > 0 ? "Y" : "N"}</td>` : blank("Y if you claim ETI this month"))}</table>
${p ? `<p class="sub">${esc(basis)} Check the figures against your payslips before you submit.</p>` : ""}
${hasList ? `<h2>Not on the EMP201: ETI per employee</h2>
<p class="sub">Keep it with your payroll records. The ETI per employee also goes on the EMP501 reconciliation.</p>
${table}` : ""}
<p class="foot">${esc(input.companyName)} · Prepared with MyExpense from your records on ${esc(input.generatedOn)}. Not issued by SARS.${hasList ? " ETI from the SARS employment tax incentive guide." : ""} Page 1 of 1</p>
</body></html>`;
}
