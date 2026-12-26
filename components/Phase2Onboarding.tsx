// ─── Intro and welcome (Phase 2, A0) ──────────────────────────────────────────
// Two screens on a new install:
//   1. Intro: the logo, one illustration of the app at work, and what
//      MyExpense does. Next opens the welcome screen.
//   2. Welcome: how do you earn? Three cards (employers only once the company
//      workspace is built). Get started stays off until one is chosen.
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
import { SvgXml } from "react-native-svg";

// The app at work: a slip in scan corners, the app's list, a work trip.
const INTRO_ART = `<svg viewBox="0 0 300 180" xmlns="http://www.w3.org/2000/svg"><ellipse cx="150" cy="96" rx="140" ry="78" fill="#F2EDE3"/><g transform="rotate(-8 62 92)"><path d="M38 52h46v74l-7.67-5-7.67 5-7.67-5-7.67 5-7.67-5-7.65 5z" fill="#FFFFFF" stroke="#171629" stroke-width="2.5" stroke-linejoin="round"/><path d="M47 66h28M47 77h28M47 88h18" stroke="#2A2840" stroke-width="2.4" stroke-linecap="round"/><path d="M47 104h28" stroke="#6B6AD8" stroke-width="3.2" stroke-linecap="round"/></g><path d="M26 46v-9h9M98 46v-9h-9M26 124v9h9M98 124v9h-9" fill="none" stroke="#6B6AD8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 84h10" stroke="#6B6AD8" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1 6"/><rect x="114" y="14" width="72" height="146" rx="13" fill="#171629"/><rect x="120" y="24" width="60" height="128" rx="6" fill="#F7F4EE"/><rect x="141" y="18" width="18" height="3" rx="1.5" fill="#3A3950"/><circle cx="129" cy="34" r="4" fill="#4FC9BF"/><rect x="137" y="31.5" width="26" height="5" rx="2.5" fill="#2A2840"/><rect x="125" y="44" width="50" height="34" rx="6" fill="#6B6AD8"/><rect x="130" y="50" width="22" height="4" rx="2" fill="#B9B8F0"/><rect x="130" y="59" width="32" height="7" rx="3" fill="#FFFFFF"/><rect x="130" y="70" width="40" height="3" rx="1.5" fill="#8F8EE6"/><rect x="130" y="70" width="26" height="3" rx="1.5" fill="#FFFFFF"/><rect x="125" y="85" width="50" height="16" rx="4" fill="#FFFFFF"/><rect x="128" y="88" width="10" height="10" rx="3" fill="#6B6AD8"/><rect x="141" y="89" width="18" height="3" rx="1.5" fill="#2A2840"/><rect x="141" y="94.5" width="12" height="2.5" rx="1.25" fill="#B5B2C2"/><rect x="163" y="90.5" width="9" height="4" rx="2" fill="#2A2840"/><rect x="125" y="105" width="50" height="16" rx="4" fill="#FFFFFF"/><rect x="128" y="108" width="10" height="10" rx="3" fill="#4FC9BF"/><rect x="141" y="109" width="18" height="3" rx="1.5" fill="#2A2840"/><rect x="141" y="114.5" width="12" height="2.5" rx="1.25" fill="#B5B2C2"/><rect x="163" y="110.5" width="9" height="4" rx="2" fill="#2A2840"/><rect x="125" y="125" width="50" height="16" rx="4" fill="#FFFFFF"/><rect x="128" y="128" width="10" height="10" rx="3" fill="#E8B16A"/><rect x="141" y="129" width="18" height="3" rx="1.5" fill="#2A2840"/><rect x="141" y="134.5" width="12" height="2.5" rx="1.25" fill="#B5B2C2"/><rect x="163" y="130.5" width="9" height="4" rx="2" fill="#2A2840"/><rect x="138" y="146" width="24" height="2.5" rx="1.25" fill="#171629"/><path d="M192 120c18 0 22-24 40-24s20 18 42 10" fill="none" stroke="#2A2840" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1 6"/><path d="M262 60c-9 0-16 7-16 16 0 12 16 26 16 26s16-14 16-26c0-9-7-16-16-16z" fill="#4FC9BF" stroke="#171629" stroke-width="2.5" stroke-linejoin="round"/><circle cx="262" cy="76" r="5.5" fill="#FFFFFF" stroke="#171629" stroke-width="2.2"/><g transform="translate(196 118)"><path d="M4 18v-6l6-9h26l7 9h3v6z" fill="#6B6AD8" stroke="#171629" stroke-width="2.4" stroke-linejoin="round"/><path d="M13 6h9v6H9zM25 6h9l4 6H25z" fill="#B9B8F0"/><circle cx="13" cy="19" r="5" fill="#171629"/><circle cx="37" cy="19" r="5" fill="#171629"/><circle cx="13" cy="19" r="2" fill="#FFFFFF"/><circle cx="37" cy="19" r="2" fill="#FFFFFF"/></g><circle cx="196" cy="34" r="17" fill="#E8B16A" stroke="#171629" stroke-width="2.5"/><path d="M188 34.5l5.5 5.5 10-11" fill="none" stroke="#171629" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M232 30v10M227 35h10" stroke="#6B6AD8" stroke-width="2.4" stroke-linecap="round"/><path d="M40 22v8M36 26h8" stroke="#4FC9BF" stroke-width="2.4" stroke-linecap="round"/></svg>`;

const LOGO = require("@/assets/images/Full-logo.gif");
const LOGO_RATIO = 117 / 640;

export function Phase2Onboarding() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const small = height < 760;
  const [page, setPage] = useState<0 | 1>(0);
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

  useEffect(() => {
    trackFunnel("onboarding_page", { page });
    logOnboardingPage(page);
  }, [page]);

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

  const disabled = page === 1 && !selected;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colour.background }}>
      {page === 0 ? (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: space.lg }}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={LOGO}
            accessibilityLabel="MyExpense"
            style={{ width: small ? 200 : 236, height: (small ? 200 : 236) * LOGO_RATIO, alignSelf: "center" }}
            resizeMode="contain"
          />
          <View style={{ alignItems: "center", marginTop: small ? 18 : 28 }} accessible={false} importantForAccessibility="no-hide-descendants">
            <SvgXml xml={INTRO_ART} width={Math.min(width - 40, 340)} height={Math.min(width - 40, 340) * 0.6} />
          </View>
          <Text
            accessibilityRole="header"
            style={{ fontSize: small ? 25 : 28, fontWeight: "800", letterSpacing: -0.8, color: colour.text, textAlign: "center", marginTop: small ? 16 : 24 }}
          >
            Tax records made easy
          </Text>
          <Text style={{ fontSize: 15.5, lineHeight: 23, color: colour.textMid, textAlign: "center", marginTop: 8 }}>
            Scan your slips, log your work trips and see your tax estimate as you go. When it is time to file, your records
            are ready for SARS.
          </Text>
        </ScrollView>
      ) : (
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
      )}

      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: space.lg }}>
        <View style={{ flexDirection: "row", justifyContent: "center", gap: 6, marginBottom: space.md }}>
          {[0, 1].map((i) => (
            <View
              key={i}
              style={{ width: i === page ? 22 : 6, height: 6, borderRadius: radius.pill, backgroundColor: i === page ? colour.primary : colour.border }}
            />
          ))}
        </View>
        <TouchableOpacity
          onPress={page === 0 ? () => setPage(1) : getStarted}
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
            {page === 0 ? "Next" : "Get started"}
          </Text>
        </TouchableOpacity>
        {page === 1 && (
          <TouchableOpacity onPress={() => setPage(0)} hitSlop={8} style={{ position: "absolute", left: 20, top: 2 }} accessibilityLabel="Back">
            <Text style={{ fontSize: 13, fontWeight: "600", color: colour.textSub }}>Back</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => router.replace("/sign-in")} hitSlop={10} style={{ alignSelf: "center", marginTop: 14 }}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: colour.textSub }}>
            Already a user? <Text style={{ color: colour.primary, fontWeight: "700" }}>Sign in</Text>
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
