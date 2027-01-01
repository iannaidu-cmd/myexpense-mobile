// SARS coverage: things sold (capital gains). Rows live in
// capital_disposals; the rules are in lib/capitalGains.ts. With a company
// open the rows are the company's (company_id set, owner only, 80%);
// otherwise the person's own (company_id null, 40%). Behind phase2_breaks.
import { allRows } from "@/lib/allRows";
import {
  capitalGainYear, companyCapitalGainYear, companyDisposalYear, countsForTurnover, disposalTaxYear, isFinancialInstrument,
  turnoverCapitalReceipts, type CapitalGainYear, type Disposal, type DisposalKind,
} from "@/lib/capitalGains";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { profileService } from "@/services/profileService";

/** A company's year: all sales (normal tax), and the turnover tax split. */
export interface CompanyGainFigures extends CapitalGainYear {
  /** 50% of what non-financial sales brought in this year (turnover tax). */
  turnoverCapital: number;
  /** 80% of the net gain on shares and crypto only: taxed normally even on
   *  turnover tax. */
  financialGain: number;
}
import { isEnabled } from "@/lib/featureFlags";
import { supabase } from "@/lib/supabase";
import { getActiveCompanyId } from "@/lib/workspace";

export interface DisposalInput {
  kind: DisposalKind;
  description: string;
  acquired_on: string | null;
  sold_on: string;
  proceeds: number;
  base_cost: number;
  selling_costs: number;
}

const COLUMNS = "id, kind, description, acquired_on, sold_on, proceeds, base_cost, selling_costs";

const clean = (r: any): Disposal => ({
  ...r,
  proceeds: Number(r.proceeds),
  base_cost: Number(r.base_cost),
  selling_costs: Number(r.selling_costs ?? 0),
});

export const capitalGainService = {
  /** The open company's sales, or the person's own when none is open. */
  list: async (userId: string, companyId: string | null = getActiveCompanyId()): Promise<Disposal[]> => {
    const base = supabase.from("capital_disposals").select(COLUMNS);
    const scoped = companyId ? base.eq("company_id", companyId) : base.eq("user_id", userId).is("company_id", null);
    const { data, error } = await allRows(scoped.order("sold_on", { ascending: false }));
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map(clean);
  },

  get: async (id: string): Promise<Disposal | null> => {
    const { data, error } = await supabase.from("capital_disposals").select(COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? clean(data) : null;
  },

  add: async (userId: string, d: DisposalInput): Promise<Disposal> => {
    const { data, error } = await supabase
      .from("capital_disposals")
      .insert({ ...d, user_id: userId, company_id: getActiveCompanyId(), description: d.description.trim() })
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return clean(data);
  },

  update: async (id: string, d: DisposalInput): Promise<Disposal> => {
    const { data, error } = await supabase
      .from("capital_disposals")
      .update({ ...d, description: d.description.trim() })
      .eq("id", id)
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return clean(data);
  },

  remove: async (id: string): Promise<void> => {
    const { error } = await supabase.from("capital_disposals").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  /** The year's capital gain figures for the tax estimate and the ITR12
   *  pack, or null when the feature is off, a company is open, or the
   *  person has never added a sale. */
  yearFigures: async (userId: string, taxYear: string): Promise<CapitalGainYear | null> => {
    if (!isEnabled("phase2_breaks") || getActiveCompanyId()) return null;
    const [all, profile] = await Promise.all([
      capitalGainService.list(userId, null),
      profileService.getProfile(userId).catch(() => null),
    ]);
    if (!all.length) return null;
    // On turnover tax, business items sold go into turnover instead and
    // their gain is left out of capital gains tax (Eighth Schedule para 57A).
    const onTurnover = onTurnoverTaxFor(profile?.turnover_tax_registered_on, taxYear);
    const rows = onTurnover ? all.filter((d) => !(disposalTaxYear(d) === taxYear && countsForTurnover(d, false))) : all;
    return capitalGainYear(rows, taxYear);
  },

  /** A person's business items sold this tax year, as 50% of proceeds, for
   *  the TT03 "Add: 50% of sale of business assets" line. */
  personalTurnoverCapital: async (userId: string, taxYear: string): Promise<number> => {
    if (!isEnabled("phase2_breaks")) return 0;
    const all = await capitalGainService.list(userId, null);
    return turnoverCapitalReceipts(all.filter((d) => disposalTaxYear(d) === taxYear), false);
  },

  /** A company's figures for its financial year ("2026/27" = ending in
   *  2027), or null without the flag or any sale. */
  companyYearFigures: async (
    userId: string,
    company: { id: string; year_end_month: number },
    yearLabel: string,
  ): Promise<CompanyGainFigures | null> => {
    if (!isEnabled("phase2_breaks")) return null;
    const all = await capitalGainService.list(userId, company.id);
    if (!all.length) return null;
    const year = companyCapitalGainYear(all, company.year_end_month, yearLabel);
    const financial = all.filter((d) => isFinancialInstrument(d.kind));
    const inYear = all.filter((d) => companyDisposalYear(company.year_end_month, d) === yearLabel);
    return {
      ...year,
      turnoverCapital: turnoverCapitalReceipts(inYear, true),
      financialGain: financial.length ? companyCapitalGainYear(financial, company.year_end_month, yearLabel).taxableCapitalGain : 0,
    };
  },
};
