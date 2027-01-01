// SARS coverage: things a person sold (capital gains). Rows live in
// capital_disposals; the rules are in lib/capitalGains.ts. People only:
// nothing here runs with a company open, or without phase2_breaks.
import { allRows } from "@/lib/allRows";
import { capitalGainYear, type CapitalGainYear, type Disposal, type DisposalKind } from "@/lib/capitalGains";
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
  list: async (userId: string): Promise<Disposal[]> => {
    const { data, error } = await allRows(
      supabase.from("capital_disposals").select(COLUMNS).eq("user_id", userId).order("sold_on", { ascending: false }),
    );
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
      .insert({ ...d, user_id: userId, description: d.description.trim() })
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
    const all = await capitalGainService.list(userId);
    if (!all.length) return null;
    return capitalGainYear(all, taxYear);
  },
};
