// ─── Next SARS date (Phase 2, F14 Home card) ──────────────────────────────────
// The next SARS date that applies to this person and the days left, from
// lib/sarsDates.ts. Shown on Home while "Remind me 7 days before" is on
// (app/sars-dates.tsx). "See all dates" opens the full list.
// ─────────────────────────────────────────────────────────────────────────────

import { daysUntil, fmtShortDate, type SarsDate } from "@/lib/sarsDates";
import { colour, radius } from "@/tokens";
import { useRouter } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";

export function daysLeftLabel(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

export function NextSarsDateCard({ dates }: { dates: SarsDate[] }) {
  const router = useRouter();
  const dated = dates.filter((d) => d.date);
  const next = dated[0];
  if (!next?.date) return null;
  const after = dated[1];

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => router.push("/sars-dates" as any)}
      accessibilityRole="button"
      accessibilityLabel={`Next SARS date, ${next.title}, ${fmtShortDate(next.date)}. See all dates`}
      style={{
        backgroundColor: colour.noir,
        borderRadius: radius.xl,
        padding: 18,
        marginBottom: 14,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2 }}>Next SARS date</Text>
        <Text style={{ fontSize: 12, fontWeight: "700", color: colour.gold }}>
          {daysLeftLabel(daysUntil(next.date))}
        </Text>
      </View>
      <Text style={{ fontSize: 30, fontWeight: "800", letterSpacing: -1, color: colour.onNoir, marginTop: 4 }}>
        {fmtShortDate(next.date)}
      </Text>
      <Text style={{ fontSize: 13, lineHeight: 18, color: colour.onNoir2, marginTop: 4 }}>
        {next.title}. {next.detail.replace(/\.$/, "")}.
      </Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 12 }}>
        <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: colour.onNoir2 }}>
          {after?.date ? `Next: ${after.title}, ${fmtShortDate(after.date)}` : ""}
        </Text>
        <Text style={{ fontSize: 13, fontWeight: "700", color: colour.onNoir }}>See all dates</Text>
      </View>
    </TouchableOpacity>
  );
}
