import { supabase } from '@/lib/supabase';
import { allRows } from '@/lib/allRows';
import { estimateTaxSaving } from '@/lib/taxRules';
import type { TaxSummary } from '@/types/database';
import { expenseService } from './expenseService';
import { incomeService } from './incomeService';
import { profileService } from './profileService';
import { getActiveCompanyId, workspaceOp, workspaceValue } from "@/lib/workspace";

export const taxService = {

  // ── Get tax summary for a user + tax year ────────────────────────────────
  getTaxSummary: async (userId: string, taxYear: string): Promise<TaxSummary | null> => {
    // The saved row is the personal one; a company is always worked out fresh.
    if (getActiveCompanyId()) return null;
    const { data, error } = await supabase
      .from('tax_summary')
      .select('*')
      .eq('user_id', userId)
      .eq('tax_year', taxYear)
      .single();

    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return data ?? null;
  },

  // ── Recalculate and upsert tax summary ───────────────────────────────────
  recalculateSummary: async (userId: string, taxYear: string): Promise<TaxSummary> => {
    // Pull live data from expenses and income
    const profile = await profileService.getProfile(userId);
    const vatRegistered = profile?.vat_registered ?? false;
    const [totals, categoryBreakdown, incomeTotals] = await Promise.all([
      expenseService.getTotals(userId, taxYear, vatRegistered),
      expenseService.getByCategory(userId, taxYear, vatRegistered),
      incomeService.getTotals(userId, taxYear),
    ]);

    const { totalExpenses, totalDeductions } = totals;
    const estTaxSaving = estimateTaxSaving(totalDeductions, incomeTotals.totalIncome, taxYear);
    const deductionRate = totalExpenses > 0
      ? Math.round((totalDeductions / totalExpenses) * 100)
      : 0;

    // ITR12 readiness: percentage of expenses that have a receipt
    const { data: expensesWithReceipts } = await allRows(supabase
      .from('expenses')
      .select('id, receipt_url')
      .eq('user_id', userId).filter('company_id', workspaceOp(), workspaceValue())
      .eq('tax_year', taxYear));

    const allExpenses = expensesWithReceipts ?? [];
    const withReceipt = allExpenses.filter((e) => e.receipt_url).length;
    const itr12ReadinessPct = allExpenses.length > 0
      ? Math.round((withReceipt / allExpenses.length) * 100)
      : 0;

    const summary = {
      user_id: userId,
      tax_year: taxYear,
      total_expenses: totalExpenses,
      total_deductions: totalDeductions,
      est_tax_saving: estTaxSaving,
      deduction_rate: deductionRate,
      itr12_readiness_pct: itr12ReadinessPct,
      category_breakdown: categoryBreakdown,
      last_calculated_at: new Date().toISOString(),
    };

    // tax_summary is one row per person and year. In a company workspace the
    // figures are the company's, so they are returned but never saved over
    // the personal row.
    if (getActiveCompanyId()) return { ...summary, id: "" } as unknown as TaxSummary;

    const { data, error } = await supabase
      .from('tax_summary')
      .upsert(summary, { onConflict: 'user_id,tax_year' })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data;
  },

  // ── Get all tax summaries across years (for history view) ─────────────────
  getAllSummaries: async (userId: string): Promise<TaxSummary[]> => {
    const { data, error } = await supabase
      .from('tax_summary')
      .select('*')
      .eq('user_id', userId)
      .order('tax_year', { ascending: false });

    if (error) throw new Error(error.message);
    return data ?? [];
  },

  // ── Get or create summary (used on dashboard load) ────────────────────────
  getOrCreate: async (userId: string, taxYear: string): Promise<TaxSummary> => {
    const existing = await taxService.getTaxSummary(userId, taxYear);
    if (existing) return existing;
    return taxService.recalculateSummary(userId, taxYear);
  },
};
