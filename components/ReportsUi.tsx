// Phase 2 Reports (company and employee): the header, the hero card and the
// section labels. The hero is the Home hero (app/(tabs)/index.tsx) in the
// same colours for each way of earning, so Home and Reports read as one app.
// The rows under each section are HomeTiles.
import { IconSymbol } from "@/components/ui/icon-symbol";
import type { HeroPalette } from "@/lib/roles";
import { colour, radius, space } from "@/tokens";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";

/** "Reports", who it's for, and the tax year (tap to change it). */
export function ReportsHeader({
  subtitle,
  taxYear,
  onYear,
}: {
  subtitle: string;
  taxYear: string;
  onYear: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg, paddingTop: 6, paddingBottom: 10 }}>
      <View style={{ flexShrink: 1, marginRight: space.md }}>
        <Text style={{ fontSize: 26, fontWeight: "800", letterSpacing: -0.5, color: colour.text }}>Reports</Text>
        <Text numberOfLines={1} style={{ fontSize: 13, color: colour.textSub, marginTop: 1 }}>{subtitle}</Text>
      </View>
      <TouchableOpacity
        onPress={onYear}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Tax year ${taxYear}, change`}
        style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
      >
        <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary }}>{taxYear}</Text>
        <IconSymbol name="chevron.right" size={13} color={colour.primary} />
      </TouchableOpacity>
    </View>
  );
}

export type HeroStat = { label: string; value: string; onPress?: () => void };

/** The Home hero: a label with "Estimate", the amount, a note and two figures. */
export function ReportsHero({
  palette,
  label,
  estimate,
  amount,
  amountColour = colour.onNoir,
  prompt,
  note,
  stats,
  onPress,
}: {
  palette: HeroPalette;
  label: string;
  /** Shows "Estimate" next to the label. */
  estimate?: boolean;
  /** The figure; leave out and pass prompt when there is none yet. */
  amount?: string;
  amountColour?: string;
  prompt?: string;
  note?: string;
  stats: [HeroStat, HeroStat];
  onPress?: () => void;
}) {
  return (
    <View style={{ backgroundColor: palette.bg, borderRadius: radius.xl, padding: 22, paddingBottom: 20, marginBottom: 6, overflow: "hidden" }}>
      <View style={{ position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: palette.large, opacity: 0.75, top: -60, right: -70 }} />
      <View style={{ position: "absolute", width: 170, height: 170, borderRadius: 85, backgroundColor: palette.small, opacity: 0.9, bottom: -75, left: -55 }} />

      <TouchableOpacity activeOpacity={0.8} disabled={!onPress} onPress={onPress}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: palette.dot }} />
          <Text style={{ fontSize: 15, fontWeight: "500", color: colour.onNoir2 }}>{label}</Text>
          {estimate && <Text style={{ fontSize: 12.5, fontWeight: "600", color: colour.onNoir2, marginLeft: 6 }}>Estimate</Text>}
        </View>
        {amount != null ? (
          <Text style={{ fontSize: 50, lineHeight: 54, fontWeight: "800", letterSpacing: -1, color: amountColour, marginTop: 8 }}>
            {amount}
          </Text>
        ) : (
          <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.5, color: colour.onNoir, marginTop: 8 }}>
            {prompt}
          </Text>
        )}
        {!!note && <Text style={{ fontSize: 12, fontWeight: "500", color: colour.onNoir2, marginTop: 6 }}>{note}</Text>}
      </TouchableOpacity>

      <View style={{ flexDirection: "row", marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.14)" }}>
        {stats.map((s, i) => (
          <TouchableOpacity
            key={s.label}
            activeOpacity={0.75}
            disabled={!s.onPress}
            onPress={s.onPress}
            style={{
              flex: 1,
              ...(i === 0
                ? { paddingRight: 12 }
                : { paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: "rgba(255,255,255,0.14)" }),
            }}
          >
            <Text style={{ fontSize: 13.5, color: colour.onNoir2 }}>{s.label}</Text>
            <Text style={{ fontSize: 19, fontWeight: "700", color: colour.onNoir, marginTop: 4 }}>{s.value}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/** Upper-case group label between tiles. */
export function ReportsSection({ children }: { children: string }) {
  return (
    <Text style={{ fontSize: 12, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", color: colour.textSub, marginTop: 14, marginBottom: 8, marginHorizontal: 2 }}>
      {children}
    </Text>
  );
}
