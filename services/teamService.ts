import { supabase } from "@/lib/supabase";
import type { EtiEmployee } from "@/lib/eti";

// ─── Team, claims and young staff incentive (Phase 2, part 4: D1 to D8) ──────
// Database side: migrations 20261227090000_team_and_claims and
// 20261227100000_company_trip_rate. Most of it goes through security definer
// functions that check who is asking; claims are read-only through row
// security. Invites and claim slips go through the company-team edge function
// (it sends the invite email and signs the slip link).
// ─────────────────────────────────────────────────────────────────────────────

export type MemberRole = "owner" | "admin" | "staff";
export type ClaimStatus = "waiting" | "approved" | "rejected" | "paid";

export interface TeamMember {
  id: string;
  user_id: string | null;
  email: string | null;
  full_name: string | null;
  role: MemberRole;
  status: "invited" | "active";
  shares_logbook: boolean;
  invited_at: string;
  joined_at: string | null;
}

export interface CompanyInvite {
  id: string;
  company_id: string;
  company_name: string;
  inviter_name: string | null;
  role: MemberRole;
  invited_at: string;
}

export interface Membership {
  member_id: string;
  company_id: string;
  company_name: string;
  owner_name: string | null;
  role: MemberRole;
  shares_logbook: boolean;
  plan: string | null;
}

export interface Claim {
  id: string;
  company_id: string;
  user_id: string;
  kind: "expense" | "trip";
  expense_id: string | null;
  trip_id: string | null;
  description: string;
  category: string | null;
  claim_date: string;
  amount: number;
  distance_km: number | null;
  rate_per_km: number | null;
  note: string | null;
  storage_path: string | null;
  status: ClaimStatus;
  reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface ClaimPerson {
  user_id: string;
  full_name: string | null;
  email: string | null;
}

export interface SharedTrip {
  id: string;
  trip_date: string | null;
  purpose: string | null;
  distance_km: number | null;
  start_address: string | null;
  end_address: string | null;
}

export interface EtiEmployeeRow extends EtiEmployee {
  id: string;
  company_id: string;
  member_id: string | null;
}

/** Error codes the database raises, turned into plain words for the screens. */
export const TEAM_ERRORS: Record<string, string> = {
  team_full: "Your team is full.",
  already_invited: "This person already has an invite or is on the team.",
  own_email: "That is your own email.",
  invite_not_found: "This invite is no longer open.",
  in_other_company: "You are already part of another company.",
  not_in_company: "You are not part of a company.",
  claims_need_growth: "Your company's plan doesn't include claims.",
  no_trip_rate: "Your company hasn't set a rate for work trips yet.",
  no_distance: "This trip has no km to claim.",
  record_not_found: "We couldn't find this record.",
  reason_needed: "Add a reason so they know what to fix.",
  not_allowed: "This claim has already been dealt with.",
  claim_not_found: "We couldn't find this claim.",
};

/** The database's error code in an error message, if there is one. */
export function teamErrorCode(e: unknown): string | null {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return Object.keys(TEAM_ERRORS).find((k) => msg.includes(k)) ?? null;
}

const num = (v: unknown) => (v == null ? null : Number(v));

function toClaim(r: any): Claim {
  return { ...r, amount: Number(r.amount), distance_km: num(r.distance_km), rate_per_km: num(r.rate_per_km) };
}

/** A random id, made on the phone so a resent claim isn't saved twice. */
export function newClientId(): string {
  const c = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
}

async function edge<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("company-team", { body });
  if (error) {
    // The function answers errors as { error: code }.
    let code: string | null = null;
    try {
      const ctx = (error as any).context;
      if (ctx?.json) code = (await ctx.json())?.error ?? null;
    } catch {
      // Not JSON: keep the general message.
    }
    throw new Error(code ?? error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export const teamService = {
  // ── Owner (D1, D2, member screen) ──────────────────────────────────────────
  team: async (companyId: string): Promise<TeamMember[]> =>
    rpc<TeamMember[]>("company_team", { cid: companyId }).then((r) => r ?? []),

  /** The plan the database counts for the company: 'starter', 'growth',
   *  'plus' or null. Developer accounts count as Plus. */
  planOf: async (companyId: string): Promise<string | null> => rpc<string | null>("company_plan_of", { cid: companyId }),

  /** Adds the invite and emails them. Returns false when the email didn't
   *  go out (the invite still stands; they see it when they sign in). */
  invite: async (companyId: string, email: string, role: "staff" | "admin"): Promise<boolean> =>
    edge<{ emailed?: boolean }>({ action: "invite", company_id: companyId, email: email.trim().toLowerCase(), role }).then(
      (r) => r.emailed !== false,
    ),

  setRole: async (memberId: string, role: "staff" | "admin"): Promise<void> => {
    const { error } = await supabase.from("company_members").update({ role }).eq("id", memberId);
    if (error) throw new Error(error.message);
  },

  /** Removes a person or cancels an invite. Their own records stay theirs. */
  remove: async (memberId: string): Promise<void> => {
    const { error } = await supabase
      .from("company_members")
      .update({ status: "left", shares_logbook: false })
      .eq("id", memberId);
    if (error) throw new Error(error.message);
  },

  sharedTripLog: async (memberId: string): Promise<SharedTrip[]> =>
    rpc<any[]>("shared_trip_log", { mid: memberId }).then((r) =>
      (r ?? []).map((t) => ({ ...t, distance_km: num(t.distance_km) })),
    ),

  // ── Staff (D3, D8) ─────────────────────────────────────────────────────────
  invites: async (): Promise<CompanyInvite[]> => rpc<CompanyInvite[]>("my_company_invites").then((r) => r ?? []),

  membership: async (): Promise<Membership | null> =>
    rpc<Membership[]>("my_company_membership").then((r) => r?.[0] ?? null),

  tripRate: async (): Promise<number | null> => rpc<number | null>("my_company_trip_rate").then((r) => num(r)),

  accept: async (inviteId: string): Promise<void> => {
    await rpc("accept_company_invite", { mid: inviteId });
  },

  decline: async (inviteId: string): Promise<void> => {
    await rpc("decline_company_invite", { mid: inviteId });
  },

  leave: async (companyId: string): Promise<void> => {
    await rpc("leave_company", { cid: companyId });
  },

  setLogbookSharing: async (share: boolean): Promise<void> => {
    await rpc("set_logbook_sharing", { share });
  },

  // ── Claims (D4, D5, D6) ────────────────────────────────────────────────────
  sendClaim: async (
    clientId: string,
    record: { expenseId?: string | null; tripId?: string | null },
    note: string,
  ): Promise<string> =>
    rpc<string>("send_claim", {
      client_id: clientId,
      expense: record.expenseId ?? null,
      trip: record.tripId ?? null,
      trip_amount: null,
      claim_note: note,
    }),

  decide: async (claimId: string, action: "approve" | "reject" | "pay", why?: string): Promise<ClaimStatus> =>
    rpc<ClaimStatus>("decide_claim", { cid: claimId, action, why: why ?? null }),

  companyClaims: async (companyId: string): Promise<Claim[]> => {
    const { data, error } = await supabase
      .from("claims")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(toClaim);
  },

  myClaims: async (userId: string): Promise<Claim[]> => {
    const { data, error } = await supabase
      .from("claims")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(toClaim);
  },

  claim: async (id: string): Promise<Claim | null> => {
    const { data, error } = await supabase.from("claims").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toClaim(data) : null;
  },

  /** Claims on a slip or trip, newest first, to show whether it was claimed. */
  claimsFor: async (record: { expenseId?: string; tripId?: string }): Promise<Claim[]> => {
    let q = supabase.from("claims").select("*");
    q = record.expenseId ? q.eq("expense_id", record.expenseId) : q.eq("trip_id", record.tripId!);
    const { data, error } = await q.order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(toClaim);
  },

  claimPeople: async (companyId: string): Promise<ClaimPerson[]> =>
    rpc<ClaimPerson[]>("claim_people", { cid: companyId }).then((r) => r ?? []),

  /** A short-lived link to a claim's slip photo, or null when there is none. */
  slipUrl: async (claimId: string): Promise<string | null> =>
    edge<{ url: string | null }>({ action: "slip", claim_id: claimId }).then((r) => r.url ?? null),

  // ── Young staff incentive (D7) ─────────────────────────────────────────────
  /** A company's young staff, or a sole proprietor's ({ userId }). */
  etiEmployees: async (employer: string | { userId: string }): Promise<EtiEmployeeRow[]> => {
    const base = supabase.from("eti_employees").select("*");
    const scoped = typeof employer === "string" ? base.eq("company_id", employer) : base.eq("user_id", employer.userId).is("company_id", null);
    const { data, error } = await scoped.order("full_name");
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      ...r,
      monthly_pay: Number(r.monthly_pay),
      hours_a_month: Number(r.hours_a_month),
    }));
  },

  saveEtiEmployee: async (
    employer: string | { userId: string },
    fields: EtiEmployee & { id?: string; member_id?: string | null },
  ): Promise<void> => {
    const { id, ...rest } = fields;
    const owner = typeof employer === "string" ? { company_id: employer } : { user_id: employer.userId, company_id: null, member_id: null };
    const row = { ...rest, full_name: rest.full_name.trim(), ...owner };
    const { error } = id
      ? await supabase.from("eti_employees").update(row).eq("id", id)
      : await supabase.from("eti_employees").insert(row);
    if (error) throw new Error(error.message);
  },

  deleteEtiEmployee: async (id: string): Promise<void> => {
    const { error } = await supabase.from("eti_employees").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};
