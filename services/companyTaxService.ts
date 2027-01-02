// ─── Company tax service (Phase 2, part 5) ────────────────────────────────────
// The company's year figures (from its income and expense records), its
// provisional tax payments (C14) and dividends (C17). Tables from migration
// 20261230090000_company_provisional_and_dividends; row security lets only
// the company's owner read or change them.
//
// yearTotals reads records through the expense and income services, which
// read the open workspace: call it with the open company only.
// ─────────────────────────────────────────────────────────────────────────────

import { companyYearTotals, dividendsTax, withPayroll, type CompanyYearTotals, type DividendRecipient } from "@/lib/companyFigures";
import type { CompanyYear } from "@/lib/companyYear";
import { dividendsTaxDue } from "@/lib/sarsDates";
import { supabase } from "@/lib/supabase";
import type { Company } from "@/services/companyService";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { payrollService } from "@/services/payrollService";
import { capitalGainService } from "@/services/capitalGainService";

export interface ProvisionalPayment {
  id: string;
  company_id: string | null;
  year_end_year: number;
  period: 1 | 2 | 3;
  amount: number;
  paid_on: string;
  payment_reference: string | null;
}

export interface Dividend {
  id: string;
  company_id: string;
  recipient_name: string;
  recipient_type: DividendRecipient;
  amount: number;
  paid_on: string;
  tax_amount: number;
  tax_due_on: string;
  dtr01_sent_on: string | null;
  tax_paid_on: string | null;
}

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Postgres numerics arrive as strings: make the money fields numbers. */
const num = <T extends object>(row: T, keys: (keyof T)[]): T => {
  const out = { ...row };
  for (const k of keys) out[k] = Number(row[k]) as T[keyof T];
  return out;
};

export const companyTaxService = {
  /** Income and expense totals for the company's financial year. */
  yearTotals: async (userId: string, company: Company, year: CompanyYear): Promise<CompanyYearTotals> => {
    const [income, expenses, payroll, gains] = await Promise.all([
      incomeService.getIncome(userId),
      expenseService.getAllExpenses(userId),
      payrollService.months(company.id),
      capitalGainService.companyYearFigures(userId, company, year.label).catch(() => null),
    ]);
    // Saved payroll months stand in for salary and UIF/SDL expenses (lib/companyFigures.ts).
    const totals = companyYearTotals(income, withPayroll(expenses, payroll), year, !!company.vat_number);
    return gains
      ? { ...totals, capitalGain: gains.taxableCapitalGain, turnoverCapital: gains.turnoverCapital, financialGain: gains.financialGain }
      : totals;
  },

  provisionalPayments: async (companyId: string, endYear: number): Promise<ProvisionalPayment[]> => {
    const { data, error } = await supabase
      .from("provisional_payments")
      .select("id, company_id, year_end_year, period, amount, paid_on, payment_reference")
      .eq("company_id", companyId)
      .eq("year_end_year", endYear)
      .order("period");
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => num(r as ProvisionalPayment, ["amount"]));
  },

  /** Saves (or replaces) one payment for the year. */
  markProvisionalPaid: async (
    userId: string,
    companyId: string,
    p: { endYear: number; period: 1 | 2 | 3; amount: number; paidOn: string; reference: string | null },
  ): Promise<void> => {
    const { error } = await supabase.from("provisional_payments").upsert(
      {
        user_id: userId,
        company_id: companyId,
        year_end_year: p.endYear,
        period: p.period,
        amount: p.amount,
        paid_on: p.paidOn,
        payment_reference: p.reference?.trim() || null,
      },
      { onConflict: "user_id,company_id,year_end_year,period" },
    );
    if (error) throw new Error(error.message);
  },

  dividends: async (companyId: string): Promise<Dividend[]> => {
    const { data, error } = await supabase
      .from("dividends")
      .select("*")
      .eq("company_id", companyId)
      .order("paid_on", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => num(r as Dividend, ["amount", "tax_amount"]));
  },

  addDividend: async (
    companyId: string,
    d: { recipientName: string; recipientType: DividendRecipient; amount: number; paidOn: Date },
  ): Promise<Dividend> => {
    const { data, error } = await supabase
      .from("dividends")
      .insert({
        company_id: companyId,
        recipient_name: d.recipientName.trim(),
        recipient_type: d.recipientType,
        amount: d.amount,
        paid_on: isoDay(d.paidOn),
        tax_amount: dividendsTax(d.amount, d.recipientType),
        tax_due_on: isoDay(dividendsTaxDue(d.paidOn)),
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return num(data as Dividend, ["amount", "tax_amount"]);
  },

  updateDividend: async (
    id: string,
    patch: Partial<Pick<Dividend, "dtr01_sent_on" | "tax_paid_on">>,
  ): Promise<Dividend> => {
    const { data, error } = await supabase.from("dividends").update(patch).eq("id", id).select().single();
    if (error) throw new Error(error.message);
    return num(data as Dividend, ["amount", "tax_amount"]);
  },

  deleteDividend: async (id: string): Promise<void> => {
    const { error } = await supabase.from("dividends").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};
