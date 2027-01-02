// Phase 2, C9: Business plans. Starter, Growth and Plus, monthly or yearly,
// each starting with a 30-day free trial. Starting the trial opens the App
// Store or Google Play sheet, which takes the payment details; the store
// charges when the free month ends unless it's cancelled there.
//
// Prices come only from the store products (RevenueCat offering "company",
// see lib/companyPlans.ts). Until those products exist the screen says so and
// shows no prices. If the store can't be reached, each price says "Price not
// available. Try again." and no free-month wording is shown without a price.
import { PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import {
  COMPANY_OFFERING,
  COMPANY_PLANS,
  PLAN_INFO,
  companyPlanFrom,
  findPackage,
  type BillingPeriod,
  type CompanyPlan,
} from "@/lib/companyPlans";
import { safeBack } from "@/lib/navigation";
import { TT03_PLAN_NOTE } from "@/lib/sarsDates";
import { openStoreSubscription } from "@/lib/storeSubscriptions";
import { useAuthStore } from "@/stores/authStore";
import { useCompanyStore } from "@/stores/companyStore";
import { useSubscriptionStore } from "@/stores/subscriptionStore";
import { colour, radius, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import Purchases, { type PurchasesOffering } from "react-native-purchases";
import { SafeAreaView } from "react-native-safe-area-context";

const COMPARE: { label: string; has: Record<CompanyPlan, boolean | string> }[] = [
  { label: "People", has: { starter: "3", growth: "15", plus: "50" } },
  { label: "Company tax and tax breaks", has: { starter: true, growth: true, plus: true } },
  { label: "Slips, trips and assets", has: { starter: true, growth: true, plus: true } },
  { label: "Company tax pack (ITR14)", has: { starter: true, growth: true, plus: true } },
  { label: "Staff send you claims", has: { starter: false, growth: true, plus: true } },
  { label: "Young staff incentive", has: { starter: false, growth: true, plus: true } },
  { label: "Pro for the owner", has: { starter: false, growth: true, plus: true } },
  { label: "Pro for everyone", has: { starter: false, growth: false, plus: true } },
];

export default function CompanyPlansScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ plan?: string }>();
  const customerInfo = useSubscriptionStore((s) => s.customerInfo);
  const isDevUser = useAuthStore((s) => s.isDevUser);
  const activeId = useCompanyStore((s) => s.activeId);
  const updateCompany = useCompanyStore((s) => s.update);

  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<BillingPeriod>("monthly");
  const [picked, setPicked] = useState<CompanyPlan>(
    COMPANY_PLANS.includes(params.plan as CompanyPlan) ? (params.plan as CompanyPlan) : "starter",
  );
  const [comparing, setComparing] = useState(false);
  const [buying, setBuying] = useState(false);

  const current = companyPlanFrom(customerInfo);

  const live = useRef(true);
  const fetchOfferings = useCallback(() => {
    Purchases.getOfferings()
      .then((o) => live.current && setOffering(o.all[COMPANY_OFFERING] ?? null))
      .catch(() => live.current && setFailed(true))
      .finally(() => live.current && setLoaded(true));
  }, []);
  useEffect(() => {
    live.current = true;
    fetchOfferings();
    return () => { live.current = false; };
  }, [fetchOfferings]);
  const load = () => {
    setLoaded(false);
    setFailed(false);
    fetchOfferings();
  };
  const allPriced = COMPANY_PLANS.every((p) => !!findPackage(offering, p, period));

  const pkg = findPackage(offering, picked, period);

  const start = async () => {
    if (!pkg) return;
    setBuying(true);
    try {
      const { customerInfo: info } = await Purchases.purchasePackage(pkg);
      useSubscriptionStore.setState({ customerInfo: info });
      const plan = companyPlanFrom(info);
      if (!plan) {
        showNotice({ title: "Your plan isn't showing yet", message: "Close and open the app in a minute. If it still isn't there, contact us." });
        return;
      }
      if (activeId) await updateCompany(activeId, { plan }).catch(() => {});
      // Growth and Plus include Pro for the owner. The webhook records the
      // plan a moment after the purchase; the next launch picks it up if not yet.
      if (plan !== "starter") {
        setTimeout(() => useAuthStore.getState().refreshPremiumStatus().catch(() => {}), 3000);
      }
      showNotice({ title: "Your free month has started." });
      router.replace("/(tabs)" as any);
    } catch (e: any) {
      if (!e?.userCancelled) {
        // Google Play refuses billing on a copy it didn't install (a test APK),
        // and RevenueCat then reports invalid arguments or a store problem.
        const codes = Purchases.PURCHASES_ERROR_CODE;
        const storeRefused = e?.code === codes.PURCHASE_INVALID_ERROR || e?.code === codes.STORE_PROBLEM_ERROR || e?.code === codes.PURCHASE_NOT_ALLOWED_ERROR;
        showNotice({
          title: "Couldn't start your free month",
          message: storeRefused
            ? `${Platform.OS === "ios" ? "The App Store" : "Google Play"} couldn't take the payment on this copy of the app. Install MyExpense from ${Platform.OS === "ios" ? "the App Store" : "Google Play"} and try again.`
            : "Please try again.",
        });
      }
    } finally {
      setBuying(false);
    }
  };

  const header = current ? "Your plan" : comparing ? "Compare plans" : "Pick a plan";

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={header} showBack onBack={() => (comparing ? setComparing(false) : safeBack(router))} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {!loaded && <ActivityIndicator color={colour.primary} style={{ marginTop: space["3xl"] }} />}

        {loaded && failed && (
          <>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Price not available. Try again.</Text>
            <PrimaryButton label="Try again" onPress={load} />
          </>
        )}

        {loaded && !failed && !offering && (
          <>
            <Text style={{ fontSize: 20, fontWeight: "800", color: colour.text, letterSpacing: -0.3 }}>
              Company plans aren't on sale yet
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, lineHeight: 21, marginTop: 8 }}>
              They will be in the App Store and Google Play soon. Your company is saved, so you can start adding income and expenses now.
            </Text>
            <PrimaryButton label="Go to my company" onPress={() => router.replace("/(tabs)" as any)} />
          </>
        )}

        {loaded && offering && comparing && (
          <>
            <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, padding: 14 }}>
              <View style={{ flexDirection: "row", paddingBottom: 8 }}>
                <Text style={{ flex: 2 }} />
                {COMPANY_PLANS.map((p) => (
                  <Text key={p} style={{ flex: 1, textAlign: "center", fontSize: 13, fontWeight: "800", color: colour.text }}>
                    {PLAN_INFO[p].name}
                  </Text>
                ))}
              </View>
              {[...COMPARE, {
                label: period === "monthly" ? "A month" : "A year",
                has: Object.fromEntries(COMPANY_PLANS.map((p) => [p, findPackage(offering, p, period)?.product.priceString ?? "Price not available. Try again."])) as Record<CompanyPlan, string>,
              }].map((row) => (
                <View key={row.label} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderTopWidth: 1, borderTopColor: colour.borderLight }}>
                  <Text style={{ flex: 2, fontSize: 13, color: colour.text }}>{row.label}</Text>
                  {COMPANY_PLANS.map((p) => {
                    const v = row.has[p];
                    return (
                      <Text key={p} style={{ flex: 1, textAlign: "center", fontSize: 13, fontWeight: "600", color: v === false ? colour.textHint : colour.text }}>
                        {v === true ? "✓" : v === false ? "-" : v}
                      </Text>
                    );
                  })}
                </View>
              ))}
            </View>
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: space.md, lineHeight: 18 }}>
              {allPriced ? "Every plan starts with 30 days free. " : ""}Prices come from the App Store or Google Play. {TT03_PLAN_NOTE}
            </Text>
            <PrimaryButton label="Pick a plan" onPress={() => setComparing(false)} />
          </>
        )}

        {loaded && offering && !comparing && (
          <>
            {current ? (
              <View style={{ marginBottom: space.lg }}>
                <Text style={{ fontSize: 13, color: colour.textSub }}>You are on</Text>
                <Text style={{ fontSize: 24, fontWeight: "800", color: colour.text, letterSpacing: -0.4 }}>{PLAN_INFO[current].name}</Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 2 }}>Up to {PLAN_INFO[current].people} people</Text>
              </View>
            ) : (
              <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: space.md }}>30 days free on every plan</Text>
            )}

            <View style={{ flexDirection: "row", backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight, borderRadius: radius.md, padding: 4, marginBottom: space.md }}>
              {(["monthly", "annual"] as BillingPeriod[]).map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => setPeriod(p)}
                  style={{ flex: 1, height: 38, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: period === p ? colour.white : "transparent" }}
                >
                  <Text style={{ fontSize: 14, fontWeight: "600", color: colour.text }}>{p === "monthly" ? "Monthly" : "Yearly"}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {COMPANY_PLANS.map((p) => {
              const pp = findPackage(offering, p, period);
              const on = current ? current === p : picked === p;
              return (
                <TouchableOpacity
                  key={p}
                  disabled={!!current}
                  onPress={() => (pp ? setPicked(p) : load())}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: "row", gap: 12, backgroundColor: colour.white, borderRadius: radius.lg, padding: 16, marginBottom: 10,
                    borderWidth: 1.5, borderColor: on ? colour.primary : colour.borderLight, opacity: pp ? 1 : 0.5,
                  }}
                >
                  <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? colour.primary : colour.border, alignItems: "center", justifyContent: "center", marginTop: 2 }}>
                    {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colour.primary }} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                      <Text style={{ flex: 1, fontSize: 16, fontWeight: "800", color: colour.text }}>{PLAN_INFO[p].name}</Text>
                      {current === p && <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.primary, marginRight: 8 }}>Your plan</Text>}
                      <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>{pp?.product.priceString ?? ""}</Text>
                    </View>
                    <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
                      {pp ? `${period === "monthly" ? "a month" : "a year"} · ` : ""}up to {PLAN_INFO[p].people} people
                    </Text>
                    {!pp && <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text, marginTop: 4 }}>Price not available. Try again.</Text>}
                    <Text style={{ fontSize: 13, color: colour.text, marginTop: 6, lineHeight: 18 }}>{PLAN_INFO[p].includes}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            <SecondaryButton label="Compare plans" onPress={() => setComparing(true)} />

            {current ? (
              <PrimaryButton label="Change plan" onPress={() => openStoreSubscription(customerInfo)} />
            ) : (
              <>
                {pkg ? (
                  <>
                    <PrimaryButton
                      label={buying ? "Opening the store..." : `Start my free month on ${PLAN_INFO[picked].name}`}
                      onPress={start}
                      disabled={buying}
                    />
                    <Text style={{ fontSize: 12.5, color: colour.textSub, textAlign: "center", marginTop: space.md, lineHeight: 18 }}>
                      Cancel any time in the free month.
                    </Text>
                  </>
                ) : (
                  <PrimaryButton label="Try again" onPress={load} />
                )}
                {/* Developer accounts skip paywalls (CLAUDE.md), company plans included. */}
                {isDevUser && (
                  <SecondaryButton label="Continue without a plan (developer)" onPress={() => router.replace("/(tabs)" as any)} />
                )}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
