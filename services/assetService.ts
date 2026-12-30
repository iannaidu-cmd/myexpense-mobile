// ─── Asset register service (Phase 2, part 5: C5) ─────────────────────────────
// public.assets (migration 20261230100000_company_assets). Row security lets
// only the company's owner read or change them. The sums are in lib/assets.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { assetsYearTotals, type AllowanceMethod, type AssetClass, type UdzKind } from "@/lib/assets";
import type { CompanyYear } from "@/lib/companyYear";
import { getCached, invalidatePrefix, setCached } from "@/lib/queryCache";
import { supabase } from "@/lib/supabase";
import type { Company } from "@/services/companyService";

export interface Asset {
  id: string;
  company_id: string;
  name: string;
  asset_class: AssetClass;
  method: AllowanceMethod;
  cost: number;
  in_use_on: string;
  useful_life_years: number | null;
  sold_on: string | null;
  sold_for: number | null;
  /** 1, or 0.55 / 0.3 for an urban development zone building bought from a developer. */
  cost_share: number;
  udz_kind: UdzKind | null;
  sez_zone: string | null;
}

export type AssetFields = Omit<Asset, "id" | "company_id">;

const toAsset = (r: Record<string, unknown>): Asset => ({
  ...(r as unknown as Asset),
  cost: Number(r.cost),
  sold_for: r.sold_for == null ? null : Number(r.sold_for),
  useful_life_years: r.useful_life_years == null ? null : Number(r.useful_life_years),
  cost_share: r.cost_share == null ? 1 : Number(r.cost_share),
});

const key = (companyId: string) => `assets:${companyId}`;

export const assetService = {
  list: async (companyId: string): Promise<Asset[]> => {
    const hit = getCached<Asset[]>(key(companyId));
    if (hit) return hit;
    const { data, error } = await supabase
      .from("assets")
      .select("*")
      .eq("company_id", companyId)
      .order("in_use_on", { ascending: false });
    if (error) throw new Error(error.message);
    const out = (data ?? []).map(toAsset);
    setCached(key(companyId), out);
    return out;
  },

  add: async (companyId: string, f: AssetFields): Promise<Asset> => {
    const { data, error } = await supabase
      .from("assets")
      .insert({ ...f, name: f.name.trim(), company_id: companyId })
      .select()
      .single();
    if (error) throw new Error(error.message);
    invalidatePrefix(key(companyId));
    return toAsset(data);
  },

  update: async (companyId: string, id: string, f: Partial<AssetFields>): Promise<Asset> => {
    const patch = { ...f, ...(f.name != null ? { name: f.name.trim() } : {}) };
    const { data, error } = await supabase.from("assets").update(patch).eq("id", id).select().single();
    if (error) throw new Error(error.message);
    invalidatePrefix(key(companyId));
    return toAsset(data);
  },

  remove: async (companyId: string, id: string): Promise<void> => {
    const { error } = await supabase.from("assets").delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidatePrefix(key(companyId));
  },

  /** What comes off the company's taxable income for the year: allowances
   *  and losses on sales, less amounts recouped on sales. */
  allowancesForYear: async (company: Company, year: CompanyYear): Promise<number> => {
    const list = await assetService.list(company.id);
    return assetsYearTotals(list, company.year_end_month, year).net;
  },
};
