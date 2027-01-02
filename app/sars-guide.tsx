// Phase 2, brief phase 6: guided steps for things done at SARS (?id=vat,
// provisional or payment_plan). Words from lib/sarsGuides.ts. Where the
// app holds the person's own figures it says whether the step applies to
// them: VAT from the last 12 months of business income (same rule as the
// VAT screen), provisional tax from how they earn.
import { SourceLine } from "@/components/CompanyUi";
import { Card, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { safeBack } from "@/lib/navigation";
import { fmtShortDate } from "@/lib/sarsDates";
import {
  EFILING_LOGIN_URL,
  SARS_EBOOKING_TOOL_URL,
  SARS_GUIDES,
  SARS_GUIDES_CHECKED,
  VAT_ACTIVITY_CODES_URL,
  nextProvisionalPayment,
  trailing12VatTurnover,
  vatPosition,
  type SarsGuideId,
  type VatPosition,
} from "@/lib/sarsGuides";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Linking, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const IDS: SarsGuideId[] = ["vat", "provisional", "payment_plan"];

export default function SarsGuideScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const guideId = IDS.find((g) => g === id);
  const user = useAuthStore((s) => s.user);
  const side = useSideRole();

  const [vat, setVat] = useState<{ position: VatPosition; turnover: number; number: string | null } | null>(null);
  const [sideIncome, setSideIncome] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user || !guideId || guideId === "payment_plan") return;
      let live = true;
      (async () => {
        const profile = await profileService.getProfile(user.id);
        if (!live) return;
        setSideIncome(!!profile?.has_side_income);
        if (guideId === "vat") {
          const rows = await incomeService.getIncome(user.id);
          if (!live) return;
          const turnover = trailing12VatTurnover(rows);
          setVat({ position: vatPosition(!!profile?.vat_registered, turnover), turnover, number: profile?.vat_number ?? null });
        }
      })().catch(() => {});
      return () => { live = false; };
    }, [user, guideId]),
  );

  if (!guideId) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="SARS steps" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 14.5, color: colour.textSub }}>These steps could not be found.</Text>
      </SafeAreaView>
    );
  }

  const g = SARS_GUIDES[guideId];
  const line = (t: string, i: number, top = 8) => (
    <Text key={i} style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, marginTop: i === 0 ? 0 : top }}>
      {t}
    </Text>
  );

  // Whether it applies to this person, from their own records.
  let mine: { label: string; value?: string; text: string } | null = null;
  if (guideId === "vat" && vat) {
    mine = {
      label: "Your business income in the last 12 months",
      value: rand(vat.turnover),
      text:
        vat.position === "registered"
          ? `You're registered for VAT${vat.number ? ` (${vat.number})` : ""}.`
          : vat.position === "must"
            ? "That's over the limit, so you must register for VAT."
            : vat.position === "may"
              ? "You don't have to register yet, but you can choose to."
              : "You don't need to register yet.",
    };
  }
  if (guideId === "provisional") {
    const applies = side === "self_employed" || side === "employer" || sideIncome;
    const next = nextProvisionalPayment();
    mine = {
      label: applies ? "This applies to you" : "This usually doesn't apply to you",
      text: applies
        ? `You earn money other than a salary. Your next payment is due by ${fmtShortDate(next.due)}.`
        : "With only a salary, your employer pays your tax through PAYE. If you start earning other money, this changes.",
    };
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={g.title} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.md }}>{g.intro}</Text>

        {mine && (
          <Card>
            <Row label={mine.label} value={mine.value ?? ""} strong />
            <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: 2 }}>{mine.text}</Text>
          </Card>
        )}

        <Card>{g.rules.map((r, i) => line(r, i))}</Card>

        <Card>
          <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text, marginBottom: 6 }}>How to do it</Text>
          {g.steps.map((s, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, paddingVertical: 6 }}>
              <Text style={{ fontSize: 15, fontWeight: "800", color: colour.primary, width: 16 }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 14.5, color: colour.text, lineHeight: 21 }}>{s}</Text>
            </View>
          ))}
          {g.other && <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginTop: 8 }}>{g.other}</Text>}
        </Card>

        <Card>
          {g.notes.map((n, i) => line(n, i))}
          <SourceLine source={g.source} checked={SARS_GUIDES_CHECKED} />
        </Card>

        <PrimaryButton label="Open SARS eFiling" onPress={() => Linking.openURL(EFILING_LOGIN_URL)} />
        {guideId === "vat" && (
          <>
            <SecondaryButton label="Book a SARS appointment" onPress={() => Linking.openURL(SARS_EBOOKING_TOOL_URL)} />
            <SecondaryButton label="Find my business activity code" onPress={() => Linking.openURL(VAT_ACTIVITY_CODES_URL)} />
            {vat && vat.position !== "registered" && (
              <SecondaryButton label="I'm registered: add my VAT number" onPress={() => router.push("/vat-summary" as any)} />
            )}
          </>
        )}
        {guideId === "provisional" && (
          <>
            <SecondaryButton label="See my tax estimate" onPress={() => router.push("/tax-liability-summary" as any)} />
            <SecondaryButton label="See my SARS dates" onPress={() => router.push("/sars-dates" as any)} />
          </>
        )}
        <SecondaryButton label={guideId === "payment_plan" ? "Open the SARS guide" : "Open the SARS page"} onPress={() => Linking.openURL(g.url)} />
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
