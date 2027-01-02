// ─── Company plans (Phase 2, part 3: C9, A6) ──────────────────────────────────
// Three company plans, each monthly or yearly, each with a 30-day free trial
// set on the store product (App Store introductory offer, Google Play free
// trial). Starting the trial takes payment details in the store's own sheet;
// the store charges when the free month ends unless it is cancelled.
//
// Prices are never written here: they come from the store products through
// RevenueCat. What has to exist in RevenueCat (Ian sets these up):
//
//   Offering      "company"
//   Packages      $rc_monthly / $rc_annual are not enough for three tiers, so
//                 custom package ids:  starter_monthly, starter_annual,
//                 growth_monthly, growth_annual, plus_monthly, plus_annual
//   Entitlements  company_starter, company_growth, company_plus
//                 (each product unlocks its own tier's entitlement; never
//                 attach a company product to the personal "pro" entitlement)
//   Store ids     every company product id starts with "company_":
//                 App Store  company_starter_monthly ... company_plus_annual,
//                            in their own subscription group (not Pro's)
//                 Play       subscriptions company_starter, company_growth,
//                            company_plus, base plans "monthly" and "annual"
//                 The RevenueCat webhook records "company_" products in
//                 profiles.company_plan, never in the person's own Pro
//                 (profiles.subscription). has_company_pro() turns that
//                 into Pro: Growth for the owner, Plus for everyone.
// ─────────────────────────────────────────────────────────────────────────────

import type { CustomerInfo, PurchasesOffering, PurchasesPackage } from "react-native-purchases";

export const COMPANY_OFFERING = "company";

export type CompanyPlan = "starter" | "growth" | "plus";
export type BillingPeriod = "monthly" | "annual";

export const COMPANY_PLANS: CompanyPlan[] = ["starter", "growth", "plus"];

export const isCompanyPlan = (p: string | null | undefined): p is CompanyPlan =>
  p === "starter" || p === "growth" || p === "plus";

export const PLAN_INFO: Record<CompanyPlan, { name: string; people: number; includes: string }> = {
  starter: { name: "Starter", people: 3, includes: "Company tax, tax breaks, slips, trips and assets" },
  growth: { name: "Growth", people: 15, includes: "Everything in Starter, plus staff claims, the young staff incentive and Pro for the owner" },
  plus: { name: "Plus", people: 50, includes: "Everything in Growth, plus Pro for everyone in the company" },
};

export const ENTITLEMENT_FOR: Record<CompanyPlan, string> = {
  starter: "company_starter",
  growth: "company_growth",
  plus: "company_plus",
};

const RANK: Record<CompanyPlan, number> = { starter: 1, growth: 2, plus: 3 };

export function packageId(plan: CompanyPlan, period: BillingPeriod): string {
  return `${plan}_${period}`;
}

/** The store package for a plan and period, if the offering has it. */
export function findPackage(
  offering: PurchasesOffering | null | undefined,
  plan: CompanyPlan,
  period: BillingPeriod,
): PurchasesPackage | null {
  return offering?.availablePackages.find((p) => p.identifier === packageId(plan, period)) ?? null;
}

/** The highest company plan the person's store purchases unlock, or null. */
export function companyPlanFrom(info: CustomerInfo | null | undefined): CompanyPlan | null {
  if (!info) return null;
  let best: CompanyPlan | null = null;
  for (const plan of COMPANY_PLANS) {
    if (info.entitlements.active[ENTITLEMENT_FOR[plan]] && (!best || RANK[plan] > RANK[best])) best = plan;
  }
  return best;
}

/** Whether a plan includes what another plan unlocks. */
export function planIncludes(have: CompanyPlan | null, need: CompanyPlan): boolean {
  return !!have && RANK[have] >= RANK[need];
}

/** Staff band (C1 step 2) to the smallest plan that fits it. */
export function planForStaffBand(band: string | null | undefined): CompanyPlan {
  if (band === "4_15") return "growth";
  if (band === "16_50") return "plus";
  return "starter";
}

// ─── A6 Locked feature and upgrade sheet ──────────────────────────────────────

/** What a locked feature needs, for the upgrade sheet. */
export interface UpgradeNeed {
  need: CompanyPlan;
  /** Store price of the plan needed for the period, e.g. "R449.00". null
   *  until the store products load. */
  needPrice: string | null;
  /** What it costs on top of the current plan for the period, in the store's
   *  currency; null when either price is missing. Equals the full price when
   *  there's no plan yet. */
  extra: number | null;
  currencyCode: string | null;
}

/** The plan a feature needs and its extra cost, from the store products only
 *  (no prices in the app). */
export function upgradeNeed(
  offering: PurchasesOffering | null | undefined,
  have: CompanyPlan | null,
  need: CompanyPlan,
  period: BillingPeriod,
): UpgradeNeed {
  const target = findPackage(offering, need, period);
  const current = have ? findPackage(offering, have, period) : null;
  const needPrice = target?.product.priceString ?? null;
  let extra: number | null = null;
  if (target && (!have || current)) {
    extra = Math.max(target.product.price - (current?.product.price ?? 0), 0);
  }
  return { need, needPrice, extra, currencyCode: target?.product.currencyCode ?? null };
}

/** "R200.00" style amount in the store's currency. */
export function formatStorePrice(amount: number, currencyCode: string | null): string {
  if (currencyCode === "ZAR") {
    return `R${amount.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${currencyCode ?? ""} ${amount.toFixed(2)}`.trim();
}
