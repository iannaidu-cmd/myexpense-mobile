import { getCached, invalidatePrefix, setCached } from "@/lib/queryCache";
import { supabase } from "@/lib/supabase";
import type { Profile } from "@/types/database";

// ─── Profile Service ──────────────────────────────────────────────────────────
// All Supabase database operations for user profiles.
// ─────────────────────────────────────────────────────────────────────────────

export interface UpdateProfile {
  full_name?: string;
  business_name?: string;
  phone?: string;
  tax_number?: string;
  work_type?: string | null;
  earning_type?: "self_employed" | "employee" | "employer";
  active_tax_year?: string;
  push_token?: string;
  terms_accepted_at?: string;
  /** The user's own choice about their own account — set to request deletion, null to cancel. */
  deletion_requested_at?: string | null;
  date_of_birth?: string | null;
  medical_aid_monthly?: number | null;
  medical_aid_dependants?: number;
  has_disability?: boolean;
  vat_registered?: boolean;
  vat_number?: string | null;
  vat_category?: "A" | "B" | null;
  travel_allowance_type?: "fixed" | "reimbursive" | "km_only" | "none" | null;
  commission_over_half?: boolean | null;
  has_company_car?: boolean | null;
  travel_check_tax_year?: string | null;
  has_side_income?: boolean | null;
  /** Phase 2: owner also paid a salary by their company (lib/roles.ts). */
  paid_by_own_company?: boolean | null;
  turnover_tax_answers?: Record<string, boolean | null> | null;
  turnover_tax_registered_on?: string | null;
  turnover_business_started_on?: string | null;
  turnover_tax_applied_on?: string | null;
}

export const profileService = {
  // ── Get profile by user id ────────────────────────────────────────────────
  getProfile: async (userId: string): Promise<Profile | null> => {
    const key = `profile:${userId}`;
    const cached = getCached<Profile>(key);
    if (cached) return cached;

    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();

    // A gateway 504 comes back with an empty message — fall back to the code
    // so Sentry reports say something (REACT-NATIVE-H was "No error message").
    if (error && error.code !== "PGRST116")
      throw new Error(error.message || `getProfile failed (${error.code || "no response"})`);
    const result = data ?? null;
    if (result) setCached(key, result, 120_000); // 2-min TTL — profile rarely changes
    return result;
  },

  // ── Update profile ────────────────────────────────────────────────────────
  updateProfile: async (
    userId: string,
    updates: UpdateProfile,
  ): Promise<Profile> => {
    const { data, error } = await supabase
      .from("profiles")
      .update(updates)
      .eq("id", userId)
      .select()
      .single();

    if (error) throw new Error(error.message);
    invalidatePrefix(`profile:${userId}`);
    return data;
  },

  // ── Get or create profile ─────────────────────────────────────────────────
  getOrCreate: async (userId: string, email?: string): Promise<Profile> => {
    const existing = await profileService.getProfile(userId);
    if (existing) return existing;

    const { data, error } = await supabase
      .from("profiles")
      .insert({ id: userId })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data;
  },
};
