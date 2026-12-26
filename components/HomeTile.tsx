// Phase 2 Home tile (prototype ".tile"): white card, solid coloured icon
// square, title and subtitle, an optional value on the right and a chevron.
// Used on the employee Home (B3) and the My IRP5s list (B6).
import { IconSymbol, type IconSymbolName } from "@/components/ui/icon-symbol";
import { colour, radius } from "@/tokens";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";

export type TileTone = "primary" | "teal" | "gold";

const TONES: Record<TileTone, { bg: string; fg: string }> = {
  primary: { bg: colour.primary, fg: colour.white },
  teal: { bg: colour.brandTeal, fg: colour.noir },
  gold: { bg: colour.gold, fg: colour.noir },
};

export function HomeTile({
  icon,
  tone,
  title,
  subtitle,
  value,
  onPress,
}: {
  icon: IconSymbolName;
  tone: TileTone;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
}) {
  const t = TONES[tone];
  return (
    <TouchableOpacity
      disabled={!onPress}
      activeOpacity={0.8}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={{
        backgroundColor: colour.white,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colour.borderLight,
        paddingVertical: 12,
        paddingLeft: 12,
        paddingRight: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 13,
        marginBottom: 10,
      }}
    >
      <View
        style={{
          width: 46, height: 46, borderRadius: 13,
          backgroundColor: t.bg, alignItems: "center", justifyContent: "center",
        }}
      >
        <IconSymbol name={icon} size={22} color={t.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", letterSpacing: -0.3, color: colour.text }}>
          {title}
        </Text>
        {!!subtitle && (
          <Text style={{ fontSize: 13, fontWeight: "500", color: colour.textSub, marginTop: 2 }}>
            {subtitle}
          </Text>
        )}
      </View>
      {!!value && (
        <Text style={{ fontSize: 19, fontWeight: "800", letterSpacing: -0.5, color: colour.text }}>
          {value}
        </Text>
      )}
      {!!onPress && <IconSymbol name="chevron.right" size={14} color={colour.textHint} />}
    </TouchableOpacity>
  );
}
