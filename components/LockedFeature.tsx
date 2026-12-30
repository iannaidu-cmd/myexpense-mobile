// Phase 2, A6: locked feature and upgrade sheet (shared pattern).
// A locked tile looks like any other Home tile, with the plan it needs named
// in plain text on the right (no label shape, brief 5.3). Tapping it opens a
// sheet with the plan needed and what it costs on top of the current plan,
// both from the store products. "See plans" opens C9 with that plan picked.
//
// Used for the company features each plan unlocks (C5, C6, C8, D7) as those
// screens are built; an unlocked tile opens the feature itself.
import { PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { HomeTile, type TileTone } from "@/components/HomeTile";
import type { IconSymbolName } from "@/components/ui/icon-symbol";
import {
  COMPANY_OFFERING,
  PLAN_INFO,
  companyPlanFrom,
  formatStorePrice,
  planIncludes,
  upgradeNeed,
  type CompanyPlan,
} from "@/lib/companyPlans";
import { useAuthStore } from "@/stores/authStore";
import { useSubscriptionStore } from "@/stores/subscriptionStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import Purchases, { type PurchasesOffering } from "react-native-purchases";

/** The company plan the owner has, and whether a plan's features are open.
 *  Developer accounts (profiles.is_dev_user) have everything open. */
export function useCompanyPlan() {
  const customerInfo = useSubscriptionStore((s) => s.customerInfo);
  const isDevUser = useAuthStore((s) => s.isDevUser);
  const plan = companyPlanFrom(customerInfo);
  return { plan, unlocked: (need: CompanyPlan) => isDevUser || planIncludes(plan, need) };
}

export function UpgradeSheet({
  visible,
  need,
  feature,
  onClose,
}: {
  visible: boolean;
  need: CompanyPlan;
  feature: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { plan } = useCompanyPlan();
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [priceState, setPriceState] = useState<"loading" | "done" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    Purchases.getOfferings()
      .then((o) => {
        if (!live) return;
        setOffering(o.all[COMPANY_OFFERING] ?? null);
        setPriceState("done");
      })
      .catch(() => live && setPriceState("failed"));
    return () => { live = false; };
  }, [visible, attempt]);

  const n = upgradeNeed(offering, plan, need, "monthly");
  const costLine =
    n.extra == null
      ? null
      : plan
        ? `${formatStorePrice(n.extra, n.currencyCode)} a month more than ${PLAN_INFO[plan].name}`
        : `${n.needPrice} a month, after a free month`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(15,15,30,0.45)", justifyContent: "flex-end" }}>
        <Pressable style={{ backgroundColor: colour.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, paddingBottom: space["3xl"] }}>
          <Text style={{ fontSize: 19, fontWeight: "800", color: colour.text }}>
            {`${feature} is on ${PLAN_INFO[need].name}`}
          </Text>
          <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, lineHeight: 20 }}>
            {PLAN_INFO[need].includes}.
          </Text>
          {costLine ? (
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginTop: space.md }}>{costLine}</Text>
          ) : priceState === "loading" ? (
            <Text style={{ fontSize: 14, color: colour.textSub, marginTop: space.md }}>Loading price</Text>
          ) : (
            <Text
              onPress={() => {
                setPriceState("loading");
                setAttempt((a) => a + 1);
              }} style={{ fontSize: 14, color: colour.textSub, marginTop: space.md }}>
              Price not available. Try again.
            </Text>
          )}
          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <PrimaryButton
              label="See plans"
              onPress={() => {
                onClose();
                router.push({ pathname: "/company-plans", params: { plan: need } } as any);
              }}
            />
            <SecondaryButton label="Not now" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A Home tile for a feature on a plan: opens the feature when the plan
 *  includes it, otherwise names the plan and opens the upgrade sheet. */
export function PlanTile({
  icon,
  tone,
  title,
  subtitle,
  need,
  onOpen,
}: {
  icon: IconSymbolName;
  tone: TileTone;
  title: string;
  subtitle?: string;
  need: CompanyPlan;
  onOpen: () => void;
}) {
  const { unlocked } = useCompanyPlan();
  const [sheet, setSheet] = useState(false);
  const open = unlocked(need);
  return (
    <>
      <HomeTile
        icon={icon}
        tone={tone}
        title={title}
        subtitle={subtitle}
        value={open ? undefined : PLAN_INFO[need].name}
        onPress={open ? onOpen : () => setSheet(true)}
      />
      {!open && <UpgradeSheet visible={sheet} need={need} feature={title} onClose={() => setSheet(false)} />}
    </>
  );
}
