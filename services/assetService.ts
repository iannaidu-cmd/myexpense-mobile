// ─── Asset register service (Phase 2, part 5: C5) ─────────────────────────────
// public.assets (migration 20261230100000_company_assets). Row security lets
// only the company's owner read or change them. The sums are in lib/assets.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { assetsYearTotals, type AllowanceMethod, type AssetClass, type UdzKind } from "@/lib/assets";
import { companyYearForLabel, type CompanyYear } from "@/lib/companyYear";
import { isEnabled } from "@/lib/featureFlags";
import {
  PERSONAL_YEAR_END_MONTH,
  linkedExpenseIds,
  personalAssetTotals,
  type PersonalAssetTotals,
} from "@/lib/personalAssets";
import { getActiveCompanyId } from "@/lib/workspace";
import { getCached, invalidatePrefix, setCached } from "@/lib/queryCache";
import { supabase } from "@/lib/supabase";
import type { Company } from "@/services/companyService";

export interface Asset {
  id: string;
  /** Null for a person's own asset (extra 4). */
  company_id: string | null;
  user_id?: string | null;
  /** Work share, 0 to 1; 1 for company assets. */
  business_use: number;
  /** The expense it was bought with, if added from one. */
  expense_id?: string | null;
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

export type AssetFields = Omit<Asset, "id" | "company_id" | "user_id" | "business_use" | "expense_id"> & {
  business_use?: number;
  expense_id?: string | null;
};

const toAsset = (r: Record<string, unknown>): Asset => ({
  ...(r as unknown as Asset),
  cost: Number(r.cost),
  sold_for: r.sold_for == null ? null : Number(r.sold_for),
  useful_life_years: r.useful_life_years == null ? null : Number(r.useful_life_years),
  cost_share: r.cost_share == null ? 1 : Number(r.cost_share),
  business_use: r.business_use == null ? 1 : Number(r.business_use),
});

const key = (companyId: string) => `assets:${companyId}`;
/** Cache owner for a person's own list; pass it where a companyId goes. */
export const personalOwner = (userId: string) => `user:${userId}`;

export interface PersonalAssetFigures extends PersonalAssetTotals {
  /** Expenses claimed through an asset instead of in full. */
  linkedIds: Set<string>;
}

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
    if (companyId.startsWith("user:")) invalidatePrefix("exp:");
    return toAsset(data);
  },

  remove: async (companyId: string, id: string): Promise<void> => {
    const { error } = await supabase.from("assets").delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidatePrefix(key(companyId));
    if (companyId.startsWith("user:")) invalidatePrefix("exp:");
  },

  /** A person's own assets (extra 4): company_id null. */
  listPersonal: async (userId: string): Promise<Asset[]> => {
    const k = key(personalOwner(userId));
    const hit = getCached<Asset[]>(k);
    if (hit) return hit;
    const { data, error } = await supabase
      .from("assets")
      .select("*")
      .eq("user_id", userId)
      .is("company_id", null)
      .order("in_use_on", { ascending: false });
    if (error) throw new Error(error.message);
    const out = (data ?? []).map(toAsset);
    setCached(k, out);
    return out;
  },

  addPersonal: async (userId: string, f: AssetFields): Promise<Asset> => {
    const { data, error } = await supabase
      .from("assets")
      .insert({ ...f, name: f.name.trim(), user_id: userId, company_id: null })
      .select()
      .single();
    if (error) throw new Error(error.message);
    invalidatePrefix(key(personalOwner(userId)));
    // Expense totals leave out expenses claimed through an asset.
    invalidatePrefix("exp:");
    return toAsset(data);
  },

  /**
   * Personal asset figures for a tax year ("2026/27"), or null when they
   * don't apply: phase2_breaks off, or a company open. Null keeps every
   * live figure as it is.
   */
  personalFigures: async (userId: string, taxYear: string): Promise<PersonalAssetFigures | null> => {
    if (!isEnabled("phase2_breaks") || getActiveCompanyId()) return null;
    const list = await assetService.listPersonal(userId);
    const year = companyYearForLabel(PERSONAL_YEAR_END_MONTH, taxYear);
    return { ...personalAssetTotals(list, year), linkedIds: linkedExpenseIds(list) };
  },

  /** What comes off the company's taxable income for the year: allowances
   *  and losses on sales, less amounts recouped on sales. */
  allowancesForYear: async (company: Company, year: CompanyYear): Promise<number> => {
    const list = await assetService.list(company.id);
    return assetsYearTotals(list, company.year_end_month, year).net;
  },
};
