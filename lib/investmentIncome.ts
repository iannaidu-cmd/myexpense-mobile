// SARS coverage: dividends and income from overseas, for people (ITR12).
// Pure figures, no I/O. Used by the estimate (services/taxLiabilityService.ts
// phase2Business), the tax summary and the ITR12 pack, behind phase2_breaks.
//
// - Dividends from South African shares are tax-free for the person: the
//   company already held back dividends tax (s10(1)(k)).
// - Dividends from overseas shares: 25/45 of the amount is tax-free for a
//   person (s10B(3)), so 20/45 is added to taxable income.
// - Interest from overseas is taxed in full and is not part of the yearly
//   tax-free interest amount (that is for South African interest only).
// - Tax already paid overseas comes off the SA tax as a credit (s6quat),
//   never more than the SA tax on that income. On dividends only the taxed
//   part's share of the overseas tax counts.

import { incomeExVat } from "@/lib/vat";

export const LOCAL_DIVIDENDS_SOURCE = "Dividends from South African shares";
export const FOREIGN_DIVIDENDS_SOURCE = "Dividends from overseas shares";
export const FOREIGN_INTEREST_SOURCE = "Interest from overseas";

/** The sources a person can pick on Add income (phase2_breaks). */
export const INVESTMENT_SOURCES = [LOCAL_DIVIDENDS_SOURCE, FOREIGN_DIVIDENDS_SOURCE, FOREIGN_INTEREST_SOURCE];

/** Part of a dividend from overseas shares that is tax-free for a person. */
export const FOREIGN_DIVIDEND_EXEMPT_SHARE = 25 / 45;
export const INVESTMENT_SOURCE_NOTE =
  "Income Tax Act s10(1)(k), s10B(3) and s6quat; SARS Interpretation Note 93 (taxation of foreign dividends).";
export const INVESTMENT_CHECKED = "1 Jan 2027";

const OVERSEAS = /overseas|foreign/i;
const DIVIDEND = /dividend/i;

/** True for the sources that can carry tax paid overseas. */
export function isOverseasSource(source: string | null | undefined): boolean {
  return source === FOREIGN_DIVIDENDS_SOURCE || source === FOREIGN_INTEREST_SOURCE;
}

interface IncomeRow {
  amount: number | string;
  vat_amount?: number | string | null;
  source?: string | null;
  category?: string | null;
  foreign_tax_paid?: number | string | null;
}

export interface InvestmentFigures {
  localDividends: number;
  foreignDividends: number;
  /** 25/45 of foreignDividends. */
  foreignDividendsExempt: number;
  foreignInterest: number;
  /** Local dividends + the tax-free part of overseas dividends. */
  exemptDividends: number;
  /** Overseas income that SA taxes: 20/45 of dividends + interest. */
  foreignTaxable: number;
  /** Tax paid overseas, as typed (dividends and interest). */
  foreignTaxPaid: number;
  /** The part of it that can come off (taxed share of dividend tax + all interest tax). */
  foreignTaxCountable: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function investmentFigures(rows: IncomeRow[]): InvestmentFigures {
  let localDividends = 0;
  let foreignDividends = 0;
  let foreignInterest = 0;
  let divTax = 0;
  let interestTax = 0;
  for (const row of rows) {
    const label = `${row.source ?? ""} ${row.category ?? ""}`;
    const amount = incomeExVat(row as { amount: number | string; vat_amount?: number | string | null });
    const tax = Math.max(0, Number(row.foreign_tax_paid ?? 0) || 0);
    if (row.source === FOREIGN_INTEREST_SOURCE) {
      foreignInterest += amount;
      interestTax += tax;
    } else if (DIVIDEND.test(label)) {
      // Bank imports name dividends like "OMDIVIDEND 439723": those are
      // South African unless marked as overseas.
      if (OVERSEAS.test(label)) {
        foreignDividends += amount;
        divTax += tax;
      } else {
        localDividends += amount;
      }
    }
  }
  const foreignDividendsExempt = r2(foreignDividends * FOREIGN_DIVIDEND_EXEMPT_SHARE);
  const taxedShare = 1 - FOREIGN_DIVIDEND_EXEMPT_SHARE;
  return {
    localDividends: r2(localDividends),
    foreignDividends: r2(foreignDividends),
    foreignDividendsExempt,
    foreignInterest: r2(foreignInterest),
    exemptDividends: r2(localDividends + foreignDividendsExempt),
    foreignTaxable: r2(foreignDividends - foreignDividendsExempt + foreignInterest),
    foreignTaxPaid: r2(divTax + interestTax),
    foreignTaxCountable: r2(divTax * taxedShare + interestTax),
  };
}

/**
 * Credit for tax paid overseas (s6quat): the countable overseas tax, never
 * more than the SA tax on that income (normal tax × its share of taxable
 * income).
 */
export function foreignTaxCredit(p: {
  countable: number;
  foreignTaxable: number;
  taxableIncome: number;
  normalTax: number;
}): number {
  const countable = Math.max(0, p.countable);
  if (countable <= 0 || p.foreignTaxable <= 0 || p.taxableIncome <= 0 || p.normalTax <= 0) return 0;
  const share = Math.min(1, p.foreignTaxable / p.taxableIncome);
  return r2(Math.min(countable, p.normalTax * share));
}

/** Plain-language steps for eFiling, or null when there is nothing to declare. */
export function investmentNote(f: InvestmentFigures, rands: (n: number) => string): string | null {
  const parts: string[] = [];
  if (f.localDividends > 0) {
    parts.push(`Dividends from South African shares (${rands(f.localDividends)}) are tax-free for you because the company already took off dividends tax. Declare them on eFiling as local dividends.`);
  }
  if (f.foreignDividends > 0) {
    parts.push(`Declare dividends from overseas shares (${rands(f.foreignDividends)}) as foreign dividends. SARS leaves out ${rands(f.foreignDividendsExempt)} of it and taxes the rest.`);
  }
  if (f.foreignInterest > 0) {
    parts.push(`Declare interest from overseas (${rands(f.foreignInterest)}) as foreign interest. It is taxed in full.`);
  }
  if (f.foreignTaxPaid > 0) {
    parts.push(`Add the ${rands(f.foreignTaxPaid)} tax taken off overseas as a foreign tax credit, with proof from the bank or broker. SARS never gives back more than the South African tax on that income.`);
  }
  return parts.length ? parts.join(" ") : null;
}
