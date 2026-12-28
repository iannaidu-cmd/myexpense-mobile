// ─── Intro and welcome (Phase 2, A0) ──────────────────────────────────────────
// The first screen on a new install, straight after the opening screen (AS):
// how do you earn? Three cards (employers only once the company workspace is
// built). Get started stays off until one is chosen. The separate intro
// screen was dropped on 28 Dec 2026 (Ian): the opening screen already shows
// the logo and "Tax records made easy".
// There's no account yet, so the choice is kept on the device
// (PENDING_EARNING_TYPE_KEY) and saved on first sign-in by ProfileSetupPrompt
// (app/_layout.tsx), which then opens Confirm details (A2).
// Replaces "How do you earn your income?" when phase2_roles is on.
// ─────────────────────────────────────────────────────────────────────────────

import { EarningChoiceCard } from "@/components/EarningChoiceCard";
import { logOnboardingDone, logOnboardingPage } from "@/lib/analytics";
import { isEarningType, pickableEarningTypes, PENDING_EARNING_TYPE_KEY, type EarningType } from "@/lib/roles";
import { PENDING_WORK_TYPE_KEY } from "@/lib/workType";
import { trackFunnel } from "@/services/funnelService";
import { colour, radius, space } from "@/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Image, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const LOGO = require("@/assets/images/Full-logo.gif");
const LOGO_RATIO = 117 / 640;

export function Phase2Onboarding() {
  const router = useRouter();
  const { height } = useWindowDimensions();
  const small = height < 760;
  const [selected, setSelected] = useState<EarningType | null>(null);
  const choices = pickableEarningTypes();

  // Pre-select a choice made earlier on this device (they went on to
  // sign-up and came back).
  useEffect(() => {
    AsyncStorage.getItem(PENDING_EARNING_TYPE_KEY)
      .then((v) => {
        if (isEarningType(v) && choices.includes(v)) setSelected(v);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The welcome screen was page 1 when the intro came first; it keeps that
  // number so onboarding_page reports stay comparable.
  useEffect(() => {
    trackFunnel("onboarding_page", { page: 1 });
    logOnboardingPage(1);
  }, []);

  const getStarted = async () => {
    if (!selected) return;
    // work_type keeps its old meaning: employees are "employed". The
    // self-employed pick freelancer, contractor or sole proprietor later on
    // My profile if they want it on their tax export.
    const workType = selected === "employee" ? "employed" : selected;
    trackFunnel("onboarding_done", { work_type: workType, earning_type: selected });
    logOnboardingDone(workType, selected);
    await AsyncStorage.setItem(PENDING_EARNING_TYPE_KEY, selected).catch(() => {});
    if (selected === "employee") await AsyncStorage.setItem(PENDING_WORK_TYPE_KEY, "employed").catch(() => {});
    else await AsyncStorage.removeItem(PENDING_WORK_TYPE_KEY).catch(() => {});
    router.replace("/sign-up");
  };

  const disabled = !selected;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colour.background }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: space.lg }} showsVerticalScrollIndicator={false}>
        <Image source={LOGO} accessibilityLabel="MyExpense" style={{ width: 170, height: 170 * LOGO_RATIO }} resizeMode="contain" />
        <Text
          accessibilityRole="header"
          style={{ fontSize: small ? 26 : 29, fontWeight: "800", letterSpacing: -0.9, lineHeight: small ? 31 : 34, color: colour.text, marginTop: small ? 14 : 20 }}
        >
          Your tax records, ready for SARS
        </Text>
        <Text style={{ fontSize: 15.5, lineHeight: 23, color: colour.textMid, marginTop: 8 }}>
          How do you earn? Choose one and the app shows only what you need. You can change this later on the Me tab.
        </Text>
        <View style={{ gap: 10, marginTop: 16 }} accessibilityRole="radiogroup">
          {choices.map((t) => (
            <EarningChoiceCard key={t} type={t} variant="welcome" selected={selected === t} onPress={() => setSelected(t)} />
          ))}
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: space.lg }}>
        <TouchableOpacity
          onPress={getStarted}
          disabled={disabled}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          style={{
            height: 54,
            borderRadius: radius.pill,
            backgroundColor: disabled ? colour.border : colour.primary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: disabled ? colour.textSub : colour.onPrimary }}>
            Get started
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace("/sign-in")} hitSlop={10} style={{ alignSelf: "center", marginTop: 14 }}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: colour.textSub }}>
            Already a user? <Text style={{ color: colour.primary, fontWeight: "700" }}>Sign in</Text>
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
