// Shared building blocks for the Phase 2 employee screens (travel check,
// travel claim, deductions, working abroad, home office, donations), so they
// look the same: white cards, one primary pill button, radio-style choices.
import { IconSymbol } from "@/components/ui/icon-symbol";
import { colour, radius, space } from "@/tokens";
import React from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";

export const rand = (n: number) => `R ${Math.round(n).toLocaleString("en-ZA")}`;

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <View style={[{
      backgroundColor: colour.white, borderRadius: radius.lg,
      borderWidth: 1, borderColor: colour.borderLight, padding: 16, marginBottom: 12,
    }, style]}>
      {children}
    </View>
  );
}

export function Row({ label, sub, value, strong }: { label: string; sub?: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8 }}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontSize: 14.5, fontWeight: strong ? "700" : "500", color: colour.text }}>{label}</Text>
        {sub && <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{sub}</Text>}
      </View>
      <Text style={{ fontSize: strong ? 17 : 15, fontWeight: strong ? "800" : "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

export function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      style={{
        height: 52, borderRadius: radius.pill,
        backgroundColor: disabled ? colour.border : colour.primary,
        alignItems: "center", justifyContent: "center", marginTop: space.md,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: "600", color: colour.white }}>{label}</Text>
    </TouchableOpacity>
  );
}

export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={{
        height: 52, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colour.border,
        backgroundColor: colour.white, alignItems: "center", justifyContent: "center", marginTop: 10,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{label}</Text>
    </TouchableOpacity>
  );
}

export type Option<T> = { value: T; title: string; sub?: string };

export function OptionRow<T>({ option, selected, onPress }: { option: Option<T>; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{
        flexDirection: "row", alignItems: "center", gap: 12,
        backgroundColor: colour.white, borderRadius: radius.md,
        borderWidth: 1.5, borderColor: selected ? colour.primary : colour.borderLight,
        paddingVertical: 14, paddingHorizontal: 16, marginBottom: 10,
      }}
    >
      <View style={{
        width: 22, height: 22, borderRadius: 11, borderWidth: 2,
        borderColor: selected ? colour.primary : colour.border,
        alignItems: "center", justifyContent: "center",
      }}>
        {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colour.primary }} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{option.title}</Text>
        {option.sub && <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{option.sub}</Text>}
      </View>
    </TouchableOpacity>
  );
}

export const YES_NO: Option<boolean>[] = [
  { value: true, title: "Yes" },
  { value: false, title: "No" },
];

/** A labelled number field. prefix "R" for money, none for days. */
export function NumberField({
  label, hint, value, onChange, prefix,
}: { label: string; hint?: string; value: string; onChange: (v: string) => void; prefix?: string }) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 6 }}>{label}</Text>
      <View style={{
        flexDirection: "row", alignItems: "center", backgroundColor: colour.white,
        borderRadius: radius.md, borderWidth: 1.5, borderColor: value ? colour.primary : colour.border,
        paddingHorizontal: space.md, height: 50,
      }}>
        {prefix && <Text style={{ fontSize: 15, color: colour.textSub, marginRight: 4 }}>{prefix}</Text>}
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ""))}
          placeholder="0"
          placeholderTextColor={colour.textHint}
          keyboardType="decimal-pad"
          style={{ flex: 1, fontSize: 16, fontWeight: "600", color: colour.text }}
        />
      </View>
      {hint && <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 6, lineHeight: 18 }}>{hint}</Text>}
    </View>
  );
}

/** A tappable list row: title, line under it, amount (or prompt) and chevron. */
export function ListRow({
  title, sub, value, onPress, last,
}: { title: string; sub: string; value?: string; onPress: () => void; last?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={{
        flexDirection: "row", alignItems: "center", paddingVertical: 14,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight,
      }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>{title}</Text>
        <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{sub}</Text>
      </View>
      {value != null && <Text style={{ fontSize: 15.5, fontWeight: "800", color: colour.text, marginRight: 8 }}>{value}</Text>}
      <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
    </TouchableOpacity>
  );
}
