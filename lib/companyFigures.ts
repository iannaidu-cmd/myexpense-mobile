// ─── Company year figures (Phase 2, part 5) ───────────────────────────────────
// One sum for a company's financial year, shared by company Home (C2),
// Reports (C18), provisional tax (C14) and the ITR14 pack (C8), so every
// screen shows the same company tax.
//
// - Income: amounts without VAT.
// - Deductions: deductible expenses, without the input VAT a VAT-registered
//   company claims back (same rule as deductibleBase in services/
//   expenseService.ts), with the same partial caps. Medical is never a
//   company deduction.
// - Taxable income: income less deductions, capital allowances on assets
//   (C5) and last year's assessed loss (C7), never below nil.
// - Tax: the small business corporation table when it may qualify,
//   otherwise 27% (lib/companyTax.ts). A company registered for turnover
//   tax (C4) pays on its sales instead, while they stay within R2.3 million.
// - Payroll: months saved on the payroll screen stand in for the salary and
//   UIF/SDL expenses (withPayroll below).
// ─────────────────────────────────────────────────────────────────────────────

import { CATEGORY_PARTIAL_CAPS } from "@/constants/categories";
import { employerContributions, type PayLineParts } from "@/lib/payLineParts";
import { companyTaxBasis, companyTaxEstimate, sbcResult, turnoverTaxEstimate, type SbcAnswers, type SbcResult } from "@/lib/companyTax";
import { inCompanyYear, type CompanyYear } from "@/lib/companyYear";
import { isMedicalCategory } from "@/lib/itr12Summary";
import { claimableInputVat, incomeExVat, incomeVat } from "@/lib/vat";

type IncomeRow = { date: string; amount: number | string; vat_amount?: number | string | null };
type ExpenseRow = {
  expense_date: string;
  amount: number | string;
  vat_amount?: number | string | null;
  business_use_pct?: number | string | null;
  category: string;
  is_deductible: boolean;
  receipt_url?: string | null;
};

export interface CompanyYearTotals {
  income: number;
  outputVat: number;
  expenses: number;
  deductions: number;
  inputVat: number;
  receipts: number;
  incomeCount: number;
  expenseCount: number;
  /** 80% of the year's net capital gain on things the company sold
   *  (lib/capitalGains.ts). Omitted = 0. */
  capitalGain?: number;
  /** Turnover tax: 50% of what business property and other non-financial
   *  assets sold for. Omitted = 0. */
  turnoverCapital?: number;
  /** Turnover tax: 80% of the net gain on shares and crypto, which turnover
   *  tax doesn't cover. Omitted = 0. */
  financialGain?: number;
}

/** Deductible part of one company expense. */
export function companyDeductible(e: ExpenseRow, vatRegistered: boolean): number {
  if (!e.is_deductible || isMedicalCategory(e.category)) return 0;
  const base = vatRegistered ? Math.max(0, Number(e.amount) - claimableInputVat(e)) : Number(e.amount);
  return base * (CATEGORY_PARTIAL_CAPS[e.category] ?? 1);
}

/** Totals for the records that fall in the company's financial year. */
export function companyYearTotals(
  income: IncomeRow[],
  expenses: ExpenseRow[],
  year: CompanyYear,
  vatRegistered: boolean,
): CompanyYearTotals {
  const inc = income.filter((i) => inCompanyYear(i.date, year));
  const exp = expenses.filter((e) => inCompanyYear(e.expense_date, year));
  return {
    income: inc.reduce((s, i) => s + incomeExVat(i), 0),
    outputVat: inc.reduce((s, i) => s + incomeVat(i), 0),
    expenses: exp.reduce((s, e) => s + Number(e.amount), 0),
    deductions: exp.reduce((s, e) => s + companyDeductible(e, vatRegistered), 0),
    inputVat: vatRegistered ? exp.reduce((s, e) => s + claimableInputVat(e), 0) : 0,
    receipts: exp.filter((e) => !!e.receipt_url).length,
    incomeCount: inc.length,
    expenseCount: exp.length,
  };
}

// ── Payroll in company tax (C16) ────────────────────────────────────────────
// When the company runs its payroll in MyExpense, the saved months are the
// salary record for company tax. Each month adds its gross pay as Salaries
// and wages, and the company's own UIF share (half the UIF on the EMP201)
// plus SDL as UIF and SDL. So nothing is counted twice:
// - Salaries and wages expenses dated in a month with saved payroll are
//   left out.
// - A UIF and SDL expense pays the month before it (the EMP201 is paid by
//   the 7th of the next month), so it is left out when that month has saved
//   payroll.
// Months with no saved payroll keep using the expenses, so a company that
// doesn't run its payroll in MyExpense is counted exactly as before.

export const SALARIES_CATEGORY = "Salaries and wages";
export const UIF_SDL_CATEGORY = "UIF and SDL";

export type PayrollMonthInput = {
  month: string;
  gross_pay: number | string;
  uif: number | string;
  sdl: number | string;
  /** Pay details per line: medical aid or pension the company pays for staff are salaries too. */
  pay_line_parts?: (PayLineParts | null)[] | null;
};

export type PayrollExpenseRow = {
  id: string;
  expense_date: string;
  amount: number;
  vat_amount: number;
  business_use_pct: null;
  category: string;
  is_deductible: true;
  receipt_url: null;
  vendor: string;
  from_payroll: true;
};

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const round2 = (n: number) => Math.round(n * 100) / 100;
const nextMonthKey = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** The expenses with saved payroll months standing in for salaries, UIF and SDL. */
export function withPayroll<E extends { expense_date: string; category: string }>(
  expenses: E[],
  payroll: PayrollMonthInput[],
): (E | PayrollExpenseRow)[] {
  const saved = payroll.filter((p) => Number(p.gross_pay) > 0);
  if (saved.length === 0) return expenses;
  const covered = new Set(saved.map((p) => p.month.slice(0, 7)));
  // The month each UIF and SDL payment is for: the one before its date.
  const leviesCovered = new Set([...covered].map(nextMonthKey));
  const kept = expenses.filter((e) => {
    const key = (e.expense_date ?? "").slice(0, 7);
    if (e.category === SALARIES_CATEGORY) return !covered.has(key);
    if (e.category === UIF_SDL_CATEGORY) return !leviesCovered.has(key);
    return true;
  });
  const rows: PayrollExpenseRow[] = [];
  for (const p of saved) {
    const key = p.month.slice(0, 7);
    const name = `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
    const base = {
      expense_date: `${key}-01`,
      vat_amount: 0,
      business_use_pct: null,
      is_deductible: true as const,
      receipt_url: null,
      from_payroll: true as const,
    };
    const contributions = (p.pay_line_parts ?? []).reduce((s, x) => s + employerContributions(x), 0);
    rows.push({ ...base, id: `payroll-${key}-salaries`, amount: round2(Number(p.gross_pay) + contributions), category: SALARIES_CATEGORY, vendor: `Payroll for ${name}` });
    const levies = round2(Number(p.uif) / 2 + Number(p.sdl));
    if (levies > 0)
      rows.push({ ...base, id: `payroll-${key}-levies`, amount: levies, category: UIF_SDL_CATEGORY, vendor: `UIF and SDL for ${name}` });
  }
  return [...kept, ...rows];
}

export interface CompanyTaxResult {
  sbc: SbcResult;
  taxableIncome: number;
  tax: number;
  /** True when the tax is turnover tax on sales (registered, sales within the limit). */
  onTurnoverTax: boolean;
  /** One line saying which basis the estimate used. */
  basis: string;
}

/** The company tax estimate for the year. */
export function companyTaxFor(
  totals: Pick<CompanyYearTotals, "income" | "deductions" | "capitalGain" | "turnoverCapital" | "financialGain">,
  company: SbcAnswers & { assessed_loss?: number | null; turnover_tax_registered?: boolean | null },
  allowances: number,
  /** The company year’s last day, "YYYY-MM-DD": picks the tax table. */
  yearEndIso: string,
): CompanyTaxResult {
  const sbc = sbcResult(company, totals.income);
  // A taxable capital gain is part of taxable income, so last year's loss
  // can come off it too. 0 for a company that sold nothing.
  const gain = Math.max(0, totals.capitalGain ?? 0);
  const taxableIncome = Math.max(totals.income - totals.deductions - allowances + gain - (company.assessed_loss ?? 0), 0);
  if (company.turnover_tax_registered) {
    // Business assets sold: 50% of what they brought in joins the turnover.
    // Shares and crypto sold: normal company tax on 80% of the gain, as
    // turnover tax doesn't cover them (filed on an ITR14).
    const turnover = totals.income + Math.max(0, totals.turnoverCapital ?? 0);
    const tt = turnoverTaxEstimate(turnover);
    const financial = Math.max(0, totals.financialGain ?? 0);
    if (tt != null)
      return {
        sbc,
        taxableIncome: turnover,
        tax: tt + (financial > 0 ? companyTaxEstimate(financial, sbc, yearEndIso) : 0),
        onTurnoverTax: true,
        basis: financial > 0
          ? "Estimate on turnover tax, from your sales, plus company tax on shares or crypto sold"
          : "Estimate on turnover tax, from your sales",
      };
    return {
      sbc,
      taxableIncome,
      tax: companyTaxEstimate(taxableIncome, sbc, yearEndIso),
      onTurnoverTax: false,
      basis: "Sales are over R2.3 million, so this estimate uses income tax",
    };
  }
  return { sbc, taxableIncome, tax: companyTaxEstimate(taxableIncome, sbc, yearEndIso), onTurnoverTax: false, basis: companyTaxBasis(sbc, yearEndIso) };
}

// ── Provisional tax (C14) ───────────────────────────────────────────────────
// SARS: the 1st payment is half the year's estimated tax; the 2nd is the
// year's estimate less the 1st payment; the optional top-up is what is still
// owed once the year's figures are final. Figures here come from the records
// so far, so each is an estimate.

export interface ProvisionalPlan {
  first: { estimate: number; paid: number | null };
  second: { estimate: number; paid: number | null };
  topUp: { estimate: number; paid: number | null };
  paidSoFar: number;
}

export function provisionalPlan(
  yearTax: number,
  paid: { period: number; amount: number }[],
  yearEnded: boolean,
): ProvisionalPlan {
  const paidOf = (p: number) => {
    const rows = paid.filter((r) => r.period === p);
    return rows.length ? rows.reduce((s, r) => s + Number(r.amount), 0) : null;
  };
  const p1 = paidOf(1);
  const p2 = paidOf(2);
  const p3 = paidOf(3);
  const firstEstimate = Math.round(yearTax / 2);
  const secondEstimate = Math.max(Math.round(yearTax - (p1 ?? firstEstimate)), 0);
  const topUpEstimate = yearEnded ? Math.max(Math.round(yearTax - (p1 ?? 0) - (p2 ?? 0)), 0) : 0;
  return {
    first: { estimate: firstEstimate, paid: p1 },
    second: { estimate: secondEstimate, paid: p2 },
    topUp: { estimate: topUpEstimate, paid: p3 },
    paidSoFar: (p1 ?? 0) + (p2 ?? 0) + (p3 ?? 0),
  };
}

// Turnover tax payments (TT02). Source: SARS turnover tax pages and guide
// TT-GEN-01-G01, checked 30 Dec 2026.
export const TT02_SOURCE = "SARS turnover tax pages and guide TT-GEN-01-G01";
export const TT02_CHECKED = "30 Dec 2026";
export const TT02_EXPLAINER =
  "On turnover tax, the company pays in advance twice a year. Fill in SARS form TT02 to get your payment reference number, then pay by internet banking to SARS-PROV. Keep the TT02 for your records. You do not send it to SARS. If you paid too little, you pay the rest after SARS assesses your TT03.";

/** What a payment is called: TT02 payments on turnover tax. */
export function periodName(p: 1 | 2 | 3, turnover: boolean): string {
  if (turnover && p !== 3) return `${p === 1 ? "1st" : "2nd"} turnover tax payment (TT02)`;
  return p === 1 ? "1st payment" : p === 2 ? "2nd payment" : "Top-up payment";
}

// ── Dividends tax (C17) ─────────────────────────────────────────────────────
/** 20% from 22 Feb 2017. Source: SARS dividends tax page, checked 10 Dec 2026. */
export const DIVIDENDS_TAX_RATE = 0.2;
export const DIVIDENDS_TAX_SOURCE = "SARS dividends tax page";
export const DIVIDENDS_TAX_CHECKED = "10 Dec 2026";

export type DividendRecipient = "sa_person" | "sa_company" | "non_resident";

/** Dividends tax the company keeps back. A South African resident company
 *  is exempt; a non-resident pays 20% unless a tax treaty lowers it (they
 *  must give the company a declaration for that, so the app uses 20%). */
export function dividendsTax(amount: number, recipient: DividendRecipient): number {
  if (recipient === "sa_company" || amount <= 0) return 0;
  return Math.round(amount * DIVIDENDS_TAX_RATE * 100) / 100;
}
