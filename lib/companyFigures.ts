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
// ─────────────────────────────────────────────────────────────────────────────

import { CATEGORY_PARTIAL_CAPS } from "@/constants/categories";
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
  totals: Pick<CompanyYearTotals, "income" | "deductions">,
  company: SbcAnswers & { assessed_loss?: number | null; turnover_tax_registered?: boolean | null },
  allowances = 0,
): CompanyTaxResult {
  const sbc = sbcResult(company, totals.income);
  const taxableIncome = Math.max(totals.income - totals.deductions - allowances - (company.assessed_loss ?? 0), 0);
  if (company.turnover_tax_registered) {
    const tt = turnoverTaxEstimate(totals.income);
    if (tt != null)
      return { sbc, taxableIncome: totals.income, tax: tt, onTurnoverTax: true, basis: "Estimate on turnover tax, from your sales" };
    return {
      sbc,
      taxableIncome,
      tax: companyTaxEstimate(taxableIncome, sbc),
      onTurnoverTax: false,
      basis: "Sales are over R2.3 million, so this estimate uses income tax",
    };
  }
  return { sbc, taxableIncome, tax: companyTaxEstimate(taxableIncome, sbc), onTurnoverTax: false, basis: companyTaxBasis(sbc) };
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
