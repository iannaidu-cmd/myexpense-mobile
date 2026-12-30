// Deploy: npx supabase functions deploy purge-deleted-accounts --no-verify-jwt
//
// Called daily by pg_cron (see supabase/migrations/20260715000000_add_account_deletion.sql)
// via pg_net, never by a user directly. Finds every profile whose 30-day
// account-deletion grace period (profiles.deletion_requested_at) has
// elapsed and permanently removes that user's identity and non-financial
// data.
//
// Per the published Account & Data Deletion Policy and the Privacy Policy's
// retention clause: transaction/expense records tied to tax filings
// (expenses, income) are RETAINED 5 years (Tax Administration Act
// record-keeping), not deleted here — only their receipt/OCR references are
// stripped. Everything else (receipts/photos, mileage, bank accounts, home
// office settings, computed tax summaries, profile PII, login) is fully
// removed within 30 days.
//
// IMPORTANT: profiles.id has `FOREIGN KEY (id) REFERENCES auth.users(id) ON
// DELETE CASCADE` (confirmed via pg_constraint/pg_get_constraintdef —
// information_schema's cross-schema join missed this FK entirely, don't
// trust it alone for this kind of check again). That means calling
// auth.admin.deleteUser() ALWAYS cascades away profiles and, through its own
// CASCADE, every retained row too — there is no way to keep expenses/income
// alive after a real deleteUser() call. So instead of deleting the auth
// user here, we anonymise + permanently ban it (email replaced, password
// rotated to a random value, banned for longer than the retention window) —
// this satisfies "email/password deleted within 30 days" and "can't sign
// back in" without breaking the FK chain the retained records depend on.
// The actual auth.users row (and cascade) is only deleted by a FUTURE job,
// once the 5-year retention period itself has elapsed — not built yet, see
// the TODO below.
//
// What is removed and what is kept, table by table, is in
// ../_shared/purgeAccount.ts.
//
// Modes (JSON body):
// - {} (the daily cron): accounts whose grace period has passed.
// - {"mode":"cleanup_purged"}: runs the current steps again on accounts
//   already purged by an older version of this job (which left receipt
//   files in sub-folders and some profile fields behind). Keeps each
//   account's original purged_at and doesn't touch the login again.
// - add "dry_run": true to either: lists the accounts and counts the files
//   and rows that would change, and changes nothing.
//
// Five of the eight user-owned tables (expenses, income, profiles, receipts,
// tax_summary) predate migration tracking and have no CREATE TABLE in this
// repo, so cascade behavior was verified directly against the live schema
// rather than assumed.
//
// TODO(follow-up, not urgent — 5 years out at the earliest): a second
// scheduled job that finds profiles where purged_at <= now() - interval
// '5 years' and calls auth.admin.deleteUser() on them, completing the
// lifecycle by finally cascading away the retained expenses/income.

import { createClient } from "npm:@supabase/supabase-js";
import {
  FULLY_DELETED_TABLES,
  KEPT_CLAIM_STATUSES,
  REMOVED_CLAIM_STATUSES,
  listAllFiles,
  purgeUserData,
  type PurgeClient,
} from "../_shared/purgeAccount.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GRACE_PERIOD_DAYS = 30;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Rows and files that would change for one account (dry run). */
async function preview(supabase: any, userId: string) {
  const count = async (table: string, build: (q: any) => any) => {
    const { count: n, error } = await build(supabase.from(table).select("*", { count: "exact", head: true }));
    if (error) throw new Error(`${table}: ${error.message}`);
    return n ?? 0;
  };
  const rows: Record<string, number> = {};
  rows.receipts = await count("receipts", (q) => q.eq("user_id", userId));
  for (const t of FULLY_DELETED_TABLES) rows[t] = await count(t, (q) => q.eq("user_id", userId));
  rows.claims_removed = await count("claims", (q) => q.eq("user_id", userId).in("status", [...REMOVED_CLAIM_STATUSES]));
  rows.claims_kept = await count("claims", (q) => q.eq("user_id", userId).in("status", [...KEPT_CLAIM_STATUSES]));
  rows.company_members = await count("company_members", (q) => q.eq("user_id", userId));
  rows.renewal_notices = await count("annual_renewal_notices", (q) => q.eq("user_id", userId).not("sent_to", "is", null));
  rows.funnel_events = await count("funnel_events", (q) => q.eq("user_id", userId));
  rows.expenses_with_slip = await count("expenses", (q) => q.eq("user_id", userId).not("storage_path", "is", null));
  const files = await listAllFiles(supabase as PurgeClient, userId);
  return { id: userId, files: files.length, rows };
}

Deno.serve(
  async (req) => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    const authHeader = req.headers.get("authorization") ?? "";
    const providedSecret = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;
    const expectedSecret = Deno.env.get("ACCOUNT_DELETION_SECRET");
    if (!expectedSecret || providedSecret !== expectedSecret) {
      return json({ error: "Unauthorized" }, 401);
    }

    const opts = await req.json().catch(() => ({}));
    const cleanup = opts?.mode === "cleanup_purged";
    const dryRun = opts?.dry_run === true;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);

    const purged: string[] = [];
    const failed: { id: string; error: string }[] = [];

    try {
      let query = supabase.from("profiles").select("id, purged_at");
      if (cleanup) {
        query = query.not("purged_at", "is", null);
      } else {
        const cutoff = new Date(Date.now() - GRACE_PERIOD_DAYS * 86_400_000).toISOString();
        query = query.not("deletion_requested_at", "is", null).is("purged_at", null).lte("deletion_requested_at", cutoff);
      }
      const { data: due, error: queryError } = await query;
      if (queryError) throw new Error(queryError.message);

      if (dryRun) {
        const accounts = [];
        for (const { id } of due ?? []) accounts.push(await preview(supabase, id));
        return json({ mode: cleanup ? "cleanup_purged" : "daily", dry_run: true, accounts });
      }

      for (const { id: userId, purged_at } of due ?? []) {
        try {
          // A clean-up keeps the original purge date: the 5-year retention
          // clock runs from it.
          const summary = await purgeUserData(supabase as unknown as PurgeClient, userId, purged_at ?? new Date().toISOString());

          if (!cleanup) {
            // Anonymise + permanently ban rather than delete — deleting the
            // auth user would CASCADE away profiles and, through it, the
            // expenses/income rows we just retained. Email and password are
            // gone (satisfies the 30-day promise); the account can never sign
            // in again (ban_duration comfortably outlasts the 5-year
            // retention window this function itself enforces).
            const { error: authUpdateError } = await supabase.auth.admin.updateUserById(userId, {
              email: `deleted-${userId}@myexpense.co.za`,
              password: crypto.randomUUID() + crypto.randomUUID(),
              ban_duration: "87600h", // 10 years — the eventual 5-year final-purge job deletes the row long before this would ever expire
            });
            if (authUpdateError) throw new Error(`auth.updateUserById: ${authUpdateError.message}`);
          }

          console.log(`purge-deleted-accounts: ${userId} done, ${summary.filesRemoved} files removed, ${summary.slipsKept} claim slips kept`);
          purged.push(userId);
        } catch (e) {
          console.error(`purge-deleted-accounts: failed for user ${userId}:`, e);
          failed.push({ id: userId, error: e instanceof Error ? e.message : String(e) });
        }
      }

      return json({ mode: cleanup ? "cleanup_purged" : "daily", purged, failed });
    } catch (e) {
      console.error("purge-deleted-accounts error:", e);
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  },
  { verifyJWT: false },
);
