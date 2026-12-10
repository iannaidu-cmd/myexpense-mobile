// ─── Earning choice card (Phase 2, A0 welcome, A2 confirm details, A4) ────────
// One of the three ways to earn: a solid icon square, a title and line, and a
// radio dot. With `onChange` instead of a radio, it shows a "Change" link
// (A2, the choice carried over from the welcome screen).
// ─────────────────────────────────────────────────────────────────────────────

import { IconSymbol } from "@/components/ui/icon-symbol";
import { EARNING_CHOICES, type EarningType } from "@/lib/roles";
import { colour, radius } from "@/tokens";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";

type Props = {
  type: EarningType;
  /** "welcome" uses the welcome screen's wording (For employers, ...). */
  variant?: "welcome" | "plain";
  selected?: boolean;
  onPress?: () => void;
  /** Shows "Change" on the right instead of a radio dot. */
  onChange?: () => void;
};

export function EarningChoiceCard({ type, variant = "plain", selected = false, onPress, onChange }: Props) {
  const c = EARNING_CHOICES[type];
  const title = variant === "welcome" ? c.welcomeTitle : c.label;
  const sub = variant === "welcome" ? c.welcomeSub() : c.sub;

  return (
    <TouchableOpacity
      onPress={onPress ?? onChange}
      activeOpacity={0.8}
      disabled={!onPress && !onChange}
      accessibilityRole={onChange ? "button" : "radio"}
      accessibilityState={onChange ? undefined : { selected }}
      accessibilityLabel={`${title}. ${sub}${onChange ? ". Change" : ""}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        backgroundColor: colour.white,
        borderWidth: 1,
        borderColor: colour.borderLight,
        borderRadius: radius.lg,
        paddingVertical: 14,
        paddingHorizontal: 12,
      }}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 12,
          backgroundColor: c.iconBg,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <IconSymbol name={c.icon} size={22} color={type === "self_employed" ? colour.text : colour.white} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: "700", letterSpacing: -0.3, color: colour.text }}>{title}</Text>
        <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: "500", color: colour.textSub, marginTop: 2 }}>{sub}</Text>
      </View>
      {onChange ? (
        <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary, paddingHorizontal: 6 }}>Change</Text>
      ) : (
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: radius.pill,
            borderWidth: 2,
            borderColor: selected ? colour.primary : colour.border,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {selected && <View style={{ width: 11, height: 11, borderRadius: radius.pill, backgroundColor: colour.primary }} />}
        </View>
      )}
    </TouchableOpacity>
  );
}
