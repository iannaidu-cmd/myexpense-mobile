// ─── Your SARS dates (Phase 2, F14 self-employed and B9 employees) ────────────
// Only the dates that apply to this person, from lib/sarsDates.ts. The next
// one is the dark blue card; the rest have date boxes coloured by type:
// payments purple, returns and top-ups gold, year end teal.
// "Remind me 7 days before" is the existing SARS deadlines notification
// preference: it schedules a push reminder for each date and shows the next
// date on Home.
// Opens from Me > Notifications and the Home "Next SARS date" card.
// ─────────────────────────────────────────────────────────────────────────────

import { MXBackHeader } from "@/components/MXBackHeader";
import { daysLeftLabel } from "@/components/NextSarsDateCard";
import { EARNING_CHOICES, effectiveEarningType } from "@/lib/roles";
import {
  daysUntil,
  fmtShortDate,
  SARS_DATES_CHECKED,
  SARS_DATES_SOURCE,
  sarsDatesFor,
  type SarsDate,
  type SarsDateKind,
} from "@/lib/sarsDates";
import {
  cancelSARSDeadlineReminders,
  getNotificationPrefs,
  saveNotificationPrefs,
  scheduleSARSDeadlineReminders,
  scheduleSarsDateReminders,
} from "@/services/notificationService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space } from "@/tokens";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StatusBar, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const COMING_UP_DAYS = 90;

const BOX: Record<SarsDateKind, { bg: string; fg: string }> = {
  payment: { bg: colour.primary50, fg: colour.primary },
  return: { bg: colour.warningBg, fg: colour.gold },
  topup: { bg: colour.warningBg, fg: colour.gold },
  year_end: { bg: colour.tealSoft, fg: colour.brandTeal },
};

function DateBox({ date, bg, monthColour }: { date: Date | null; bg: string; monthColour: string }) {
  return (
    <View
      style={{
        width: 46,
        height: 50,
        borderRadius: 12,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {date ? (
        <>
          <Text style={{ fontSize: 10, fontWeight: "700", letterSpacing: 0.6, color: monthColour }}>
            {date.toLocaleDateString("en-ZA", { month: "short" }).toUpperCase()}
          </Text>
          <Text style={{ fontSize: 20, fontWeight: "800", color: colour.text, marginTop: -1 }}>{date.getDate()}</Text>
        </>
      ) : (
        <Text style={{ fontSize: 11, fontWeight: "800", color: monthColour }}>TBC</Text>
      )}
    </View>
  );
}

function DateRow({ item, isNext }: { item: SarsDate; isNext: boolean }) {
  const days = item.date ? daysUntil(item.date) : null;
  const box = BOX[item.kind];
  return (
    <View
      accessible
      accessibilityLabel={`${item.title}, ${item.date ? fmtShortDate(item.date) : "to be confirmed"}. ${item.detail}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 14,
        borderRadius: radius.lg,
        marginBottom: 10,
        backgroundColor: isNext ? colour.sarsNextBg : colour.white,
        borderWidth: isNext ? 0 : 1,
        borderColor: colour.borderLight,
      }}
    >
      <DateBox date={item.date} bg={isNext ? colour.white : box.bg} monthColour={isNext ? colour.primary : box.fg} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: isNext ? colour.onNoir : colour.text, letterSpacing: -0.2 }}>
          {item.title}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 17, color: isNext ? colour.primary200 : colour.textSub, marginTop: 2 }}>
          {item.detail}
        </Text>
      </View>
      {days !== null && (
        <Text style={{ fontSize: 12, fontWeight: "700", color: isNext ? colour.gold : colour.textSub }}>
          {daysLeftLabel(days)}
        </Text>
      )}
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.textSub, marginTop: 6, marginBottom: 10, marginLeft: 2 }}>
      {children}
    </Text>
  );
}

export default function SarsDatesScreen() {
  const { user, earningType, hasSideIncome } = useAuthStore();
  const role = effectiveEarningType(earningType);
  const [fullName, setFullName] = useState("");
  const [remind, setRemind] = useState(true);

  const dates = useMemo(() => sarsDatesFor({ earningType: role, hasSideIncome }), [role, hasSideIncome]);

  useEffect(() => {
    getNotificationPrefs().then((p) => setRemind(p.sarsDeadlines));
    if (user)
      profileService
        .getProfile(user.id)
        .then((p) => setFullName(p?.full_name ?? ""))
        .catch(() => {});
  }, [user]);

  const toggleRemind = async (value: boolean) => {
    setRemind(value);
    const prefs = await getNotificationPrefs();
    await saveNotificationPrefs({ ...prefs, sarsDeadlines: value });
    try {
      if (value) {
        await scheduleSARSDeadlineReminders();
        await scheduleSarsDateReminders(dates);
      } else {
        await cancelSARSDeadlineReminders();
      }
    } catch (e) {
      console.warn("SARS reminders not updated:", e);
    }
  };

  const now = new Date();
  const comingUp = dates.filter((d) => d.date && daysUntil(d.date, now) <= COMING_UP_DAYS);
  const later = dates.filter((d) => !comingUp.includes(d));
  const laterYears = new Set(later.filter((d) => d.date).map((d) => d.date!.getFullYear()));
  const laterTitle = laterYears.size === 1 ? `Later in ${[...laterYears][0]}` : "Later";
  const nextId = dates.find((d) => d.date)?.id;

  const subtitle = [fullName, EARNING_CHOICES[role].label].filter(Boolean).join(" · ");

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXBackHeader title="Your SARS dates" subtitle={subtitle} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space["5xl"] }} showsVerticalScrollIndicator={false}>
        {comingUp.length > 0 && <SectionTitle>Coming up</SectionTitle>}
        {comingUp.map((d) => (
          <DateRow key={d.id} item={d} isNext={d.id === nextId} />
        ))}

        {later.length > 0 && <SectionTitle>{laterTitle}</SectionTitle>}
        {later.map((d) => (
          <DateRow key={d.id} item={d} isNext={d.id === nextId} />
        ))}

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            backgroundColor: colour.white,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colour.borderLight,
            padding: 14,
            marginTop: 4,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Remind me 7 days before</Text>
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>On your phone and on Home</Text>
          </View>
          <Switch
            value={remind}
            onValueChange={toggleRemind}
            trackColor={{ false: colour.border, true: colour.primary }}
            thumbColor={colour.white}
            accessibilityLabel="Remind me 7 days before"
          />
        </View>

        <Text style={{ fontSize: 12.5, lineHeight: 18, color: colour.textSub, marginTop: space.lg }}>
          From the {SARS_DATES_SOURCE}, checked {SARS_DATES_CHECKED}. A date on a weekend or public holiday moves to
          the business day before it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
