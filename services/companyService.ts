import type { SezCheck, TurnoverAnswers } from "@/lib/companyChecks";
import { supabase } from "@/lib/supabase";

// ─── Company service (Phase 2, part 3) ────────────────────────────────────────
// companies and company_members (migration 20261223090000_company_workspace).
// Row security lets an owner read and change only their own companies.
// ─────────────────────────────────────────────────────────────────────────────

export type EntityType = "pty" | "cc";
export type StaffBand = "just_me" | "2_3" | "4_15" | "16_50";

export interface Company {
  id: string;
  owner_id: string;
  name: string;
  entity_type: EntityType;
  registration_number: string | null;
  income_tax_number: string | null;
  vat_number: string | null;
  year_end_month: number;
  staff_band: StaffBand | null;
  plan: string | null;
  turnover_tax_registered: boolean;
  turnover_tax_since: string | null;
  /** Two-month VAT periods the company files for (C12). */
  vat_category: "A" | "B" | null;
  /** Assessed loss carried forward from last year (C7). Lowers taxable income. */
  assessed_loss: number | null;
  owners_all_people: boolean | null;
  owners_hold_other_shares: boolean | null;
  investment_or_personal_services_over_20pct: boolean | null;
  sbc_checked_at: string | null;
  /** What the company pays back for each km of a work trip (D4). The
   *  company's own choice, never a SARS rate. NULL until the owner sets it. */
  trip_rate_per_km: number | null;
  /** Turnover tax check answers (C4), lib/companyChecks.ts. */
  turnover_tax_answers: TurnoverAnswers | null;
  /** Special economic zone check answers (C10). */
  sez_check: SezCheck | null;
  created_at: string;
  updated_at: string;
}

export type CompanyFields = Partial<
  Omit<Company, "id" | "owner_id" | "created_at" | "updated_at">
>;

const clean = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : null;
};

export const companyService = {
  /** Companies the person owns, oldest first. */
  listOwned: async (userId: string): Promise<Company[]> => {
    const { data, error } = await supabase
      .from("companies")
      .select("*")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Company[];
  },

  create: async (userId: string, fields: CompanyFields & { name: string }): Promise<Company> => {
    const { data, error } = await supabase
      .from("companies")
      .insert({
        ...fields,
        owner_id: userId,
        name: fields.name.trim(),
        registration_number: clean(fields.registration_number),
        income_tax_number: clean(fields.income_tax_number),
        vat_number: clean(fields.vat_number),
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    // The owner is also a member, so team screens (part 4) list them.
    await supabase
      .from("company_members")
      .insert({ company_id: data.id, user_id: userId, role: "owner", status: "active" });
    return data as Company;
  },

  update: async (id: string, fields: CompanyFields): Promise<Company> => {
    const patch: CompanyFields = { ...fields };
    if ("name" in patch && patch.name != null) patch.name = patch.name.trim();
    for (const k of ["registration_number", "income_tax_number", "vat_number"] as const) {
      if (k in patch) patch[k] = clean(patch[k]);
    }
    const { data, error } = await supabase.from("companies").update(patch).eq("id", id).select().single();
    if (error) throw new Error(error.message);
    return data as Company;
  },
};
