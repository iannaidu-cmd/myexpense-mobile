// Deploy: npx supabase functions deploy revenuecat-webhook --no-verify-jwt
//
// Receives RevenueCat webhook events and syncs `profiles` so authStore's
// isPremium/isAccessBlocked (the only things that actually gate features)
// reflect real payment state. Without this, purchases only update local
// RevenueCat SDK state on-device and never unlock anything server-side.
//
// Configure in the RevenueCat dashboard (Project settings > Integrations >
// Webhooks): URL = this function's deployed URL, Authorization header value
// = REVENUECAT_WEBHOOK_SECRET (set via `npx supabase secrets set`).
//
// app_user_id in the payload is always the Supabase auth.uid(), since
// lib/purchases.ts calls Purchases.configure({ appUserID: userId }).
//
// ACCESS RULES (MyExpense, applies to iOS, Android and web):
// - Paid and cancelled: Pro stays on until the end of the paid period.
//   EXPIRATION fires then and switches the user to free.
// - Refunded: Pro stays on for 7 days from the refund, then ends. The
//   cut-off is enforced by the `expire-refunded-pro` pg_cron job, which
//   switches `subscription` to "free" once `subscription_expires_at` has
//   passed for any profile with `refunded_at` set.
// - Payment failed: unchanged. BILLING_ISSUE starts the 7-day grace period
//   that authStore enforces, and EXPIRATION ends access.
import { createClient } from "npm:@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ACTIVE_EVENT_TYPES = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "PRODUCT_CHANGE",
  "NON_RENEWING_PURCHASE",
]);

// Store product ids for company plans start with this (see lib/companyPlans.ts).
const COMPANY_PRODUCT_PREFIX = "company_";

// How long a refunded user keeps Pro after the refund.
const REFUND_ACCESS_MS = 7 * 24 * 60 * 60 * 1000;

type CompanyPlan = "starter" | "growth" | "plus";
const PLAN_RANK: Record<CompanyPlan, number> = { starter: 1, growth: 2, plus: 3 };

/** "company_growth_annual" (App Store) or "company_growth:annual" (Play) → "growth". */
function companyPlanOf(productId: unknown): CompanyPlan | null {
  if (typeof productId !== "string") return null;
  const m = /^company_(starter|growth|plus)(?:[_:]|$)/.exec(productId);
  return m ? (m[1] as CompanyPlan) : null;
}

// Company plan events. Same access rules as personal Pro, applied to
// profiles.company_plan / company_plan_expires_at:
// - Purchase, renewal, resubscribe: the plan runs to the store's expiry.
// - PRODUCT_CHANGE: moving up (Starter → Growth → Plus) applies now, as in
//   the Phase 2 prototype ("You are on Plus. Up to 50 people can now
//   join."). Moving down applies from the next payment, so nothing changes
//   now; the RENEWAL that follows carries the new product.
// - Cancelled: runs to the end of the paid period, then EXPIRATION clears it.
// - Refunded: 7 days from the refund, never extended by repeat events.
// - Payment failed: nothing; the plan ends at its expiry unless the store
//   recovers the payment (RENEWAL).
// Only events for the plan on record change it, so a late event for an old
// product never undoes a newer one.
// deno-lint-ignore no-explicit-any
async function handleCompanyEvent(supabase: any, appUserId: string, type: string, event: any) {
  const plan = companyPlanOf(event.product_id);
  const expirationAtMs: number | null = event.expiration_at_ms ?? null;
  const update = async (values: Record<string, unknown>) => {
    const { error } = await supabase.from("profiles").update(values).eq("id", appUserId);
    if (error) throw new Error(error.message);
  };
  const current = async () => {
    const { data, error } = await supabase
      .from("profiles")
      .select("company_plan, company_plan_expires_at")
      .eq("id", appUserId)
      .single();
    if (error) throw new Error(error.message);
    return data as { company_plan: CompanyPlan | null; company_plan_expires_at: string | null } | null;
  };

  if (type === "PRODUCT_CHANGE") {
    const next = companyPlanOf(event.new_product_id);
    if (!next) return;
    const row = await current();
    const held = row?.company_plan ?? null;
    if (held && PLAN_RANK[next] <= PLAN_RANK[held]) return; // down or same: from the next payment
    await update({
      company_plan: next,
      company_plan_expires_at: expirationAtMs ? new Date(expirationAtMs).toISOString() : row?.company_plan_expires_at ?? null,
    });
    return;
  }

  if (!plan) return;

  if (ACTIVE_EVENT_TYPES.has(type)) {
    await update({
      company_plan: plan,
      company_plan_expires_at: expirationAtMs ? new Date(expirationAtMs).toISOString() : null,
    });
    return;
  }

  if (type !== "CANCELLATION" && type !== "EXPIRATION") return;
  const row = await current();
  if (!row || row.company_plan !== plan) return;

  if (type === "EXPIRATION") {
    // A refunded plan keeps its 7 days; has_company_pro() stops at the expiry.
    const keepsRefundDays = !!row.company_plan_expires_at && new Date(row.company_plan_expires_at).getTime() > Date.now();
    if (!keepsRefundDays) await update({ company_plan: null, company_plan_expires_at: null });
    return;
  }

  const now = Date.now();
  const isRefund =
    event.cancel_reason !== "BILLING_ERROR" &&
    (event.cancel_reason === "CUSTOMER_SUPPORT" || (expirationAtMs !== null && expirationAtMs <= now));
  if (isRefund) {
    const storedMs = row.company_plan_expires_at ? new Date(row.company_plan_expires_at).getTime() : Infinity;
    await update({ company_plan_expires_at: new Date(Math.min(storedMs, now + REFUND_ACCESS_MS)).toISOString() });
  } else if (expirationAtMs) {
    await update({ company_plan_expires_at: new Date(expirationAtMs).toISOString() });
  }
}

Deno.serve(
  async (req) => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    // RevenueCat sends whatever you configure as "Authorization header value"
    // verbatim; it does not add a "Bearer " prefix itself. Accept the raw
    // secret either bare or Bearer-prefixed so it matches regardless of how
    // the value was entered on the RevenueCat side.
    const authHeader = req.headers.get("authorization") ?? "";
    const providedSecret = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;
    const expectedSecret = Deno.env.get("REVENUECAT_WEBHOOK_SECRET");
    if (!expectedSecret || providedSecret !== expectedSecret) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    try {
      const body = await req.json().catch(() => ({}));
      const event = body?.event ?? {};
      const type: string | undefined = event.type;
      const appUserId: string | undefined = event.app_user_id;

      if (!type || !appUserId) {
        return new Response(JSON.stringify({ error: "Missing event.type or event.app_user_id" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, serviceKey);

      // Company plans (Phase 2) are a separate subscription from personal
      // Pro: buying, cancelling or ending one must never change the person's
      // own Pro (profiles.subscription). Every company store product id
      // starts with "company_" (on Play the id arrives as
      // "company_starter:monthly"). Their events only set
      // profiles.company_plan / company_plan_expires_at, which
      // has_company_pro() reads: Growth gives the owner Pro, Plus gives Pro to
      // the owner and every active member.
      const isCompanyProduct = (id: unknown) => typeof id === "string" && id.startsWith(COMPANY_PRODUCT_PREFIX);
      if (isCompanyProduct(event.product_id) || isCompanyProduct(event.new_product_id)) {
        await handleCompanyEvent(supabase, appUserId, type, event);
        return new Response(JSON.stringify({ received: true, type, company_plan: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const setFree = async () => {
        const { error } = await supabase
          .from("profiles")
          .update({
            subscription: "free",
            subscription_expires_at: null,
            billing_issue_detected_at: null,
            refunded_at: null,
            subscription_will_renew: null,
          })
          .eq("id", appUserId);
        if (error) throw new Error(error.message);
      };

      if (ACTIVE_EVENT_TYPES.has(type)) {
        // Purchase, renewal or resubscribe: full access to the real expiry,
        // and any earlier refund window is cleared.
        const expirationAtMs: number | null = event.expiration_at_ms ?? null;
        const { error } = await supabase
          .from("profiles")
          .update({
            subscription: "pro",
            subscription_expires_at: expirationAtMs ? new Date(expirationAtMs).toISOString() : null,
            billing_issue_detected_at: null,
            refunded_at: null,
            // Read by annual-renewal-reminder: which store to name, and
            // whether the plan will renew (UNCANCELLATION turns it back on).
            subscription_store: event.store ?? null,
            subscription_will_renew: type !== "NON_RENEWING_PURCHASE",
          })
          .eq("id", appUserId);
        if (error) throw new Error(error.message);
      } else if (type === "BILLING_ISSUE") {
        // Only set the timestamp if it isn't already set, so repeated retry
        // webhooks for the same unresolved issue don't keep pushing the
        // 7-day grace-period deadline forward.
        const { data: profile, error: selectError } = await supabase
          .from("profiles")
          .select("billing_issue_detected_at")
          .eq("id", appUserId)
          .single();
        if (selectError) throw new Error(selectError.message);
        if (!profile?.billing_issue_detected_at) {
          const { error } = await supabase
            .from("profiles")
            .update({ billing_issue_detected_at: new Date().toISOString() })
            .eq("id", appUserId);
          if (error) throw new Error(error.message);
        }
      } else if (type === "EXPIRATION") {
        // Paid period is over: access ends now. The one exception is a user
        // inside their 7-day refund window; the cron job ends that one.
        const { data: profile, error: selectError } = await supabase
          .from("profiles")
          .select("refunded_at, subscription_expires_at")
          .eq("id", appUserId)
          .single();
        if (selectError) throw new Error(selectError.message);
        const inRefundWindow =
          !!profile?.refunded_at &&
          !!profile?.subscription_expires_at &&
          new Date(profile.subscription_expires_at).getTime() > Date.now();
        if (!inRefundWindow) await setFree();
      } else if (type === "CANCELLATION") {
        const now = Date.now();
        const expirationAtMs: number | null = event.expiration_at_ms ?? null;
        // A failed renewal also arrives as CANCELLATION (BILLING_ERROR),
        // usually with an expiry already in the past. That is not a refund:
        // the billing-issue grace period covers it, so never treat it as one.
        const isRefund =
          event.cancel_reason !== "BILLING_ERROR" &&
          (event.cancel_reason === "CUSTOMER_SUPPORT" ||
            (expirationAtMs !== null && expirationAtMs <= now));

        if (isRefund) {
          // Refund: 7 days of Pro from the refund. Repeat webhooks for the
          // same refund never extend the window.
          const { data: profile, error: selectError } = await supabase
            .from("profiles")
            .select("refunded_at")
            .eq("id", appUserId)
            .single();
          if (selectError) throw new Error(selectError.message);
          const refundedAtMs = profile?.refunded_at ? new Date(profile.refunded_at).getTime() : now;
          const { error } = await supabase
            .from("profiles")
            .update({
              refunded_at: new Date(refundedAtMs).toISOString(),
              subscription_expires_at: new Date(refundedAtMs + REFUND_ACCESS_MS).toISOString(),
              subscription_will_renew: false,
            })
            .eq("id", appUserId);
          if (error) throw new Error(error.message);
        } else {
          // Normal cancellation (or failed payment): they paid for this
          // period, so access runs to the end of it. EXPIRATION fires then.
          const { error } = await supabase
            .from("profiles")
            .update({
              subscription_expires_at: expirationAtMs ? new Date(expirationAtMs).toISOString() : null,
              // Auto-renew turned off, or a failed renewal: it won't renew
              // unless an UNCANCELLATION or RENEWAL arrives.
              subscription_will_renew: false,
            })
            .eq("id", appUserId);
          if (error) throw new Error(error.message);
        }
      }
      // Any other event types: no-op.

      return new Response(JSON.stringify({ received: true, type }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (e) {
      console.error("revenuecat-webhook error:", e);
      return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  },
  { verifyJWT: false },
);
