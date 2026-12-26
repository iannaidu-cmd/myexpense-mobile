// Building blocks for the Phase 2 company screens (C1 setup, C3 small business
// check, C7 details). Same look as components/EmployeeUi.tsx.
import { colour, radius, space } from "@/tokens";
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { IconSymbol } from "@/components/ui/icon-symbol";

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function TextField({
  label, hint, error, value, onChange, placeholder, keyboardType, autoCapitalize, maxLength,
}: {
  maxLength?: number;
  label: string;
  hint?: string;
  error?: string | null;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad" | "numbers-and-punctuation" | "decimal-pad";
  autoCapitalize?: "none" | "words" | "characters";
}) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 6 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colour.textHint}
        keyboardType={keyboardType ?? "default"}
        autoCapitalize={autoCapitalize ?? "words"}
        autoCorrect={false}
        maxLength={maxLength}
        style={{
          backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1.5,
          borderColor: error ? colour.danger : value ? colour.primary : colour.border,
          paddingHorizontal: space.md, height: 50, fontSize: 16, fontWeight: "600", color: colour.text,
        }}
      />
      {(error || hint) && (
        <Text style={{ fontSize: 12.5, color: error ? colour.danger : colour.textSub, marginTop: 6, lineHeight: 18 }}>
          {error || hint}
        </Text>
      )}
    </View>
  );
}

/** A question with Yes and No side by side. */
export function YesNoQuestion({
  title, sub, value, onChange, onSubPress,
}: { title: string; sub?: string; value: boolean | null; onChange: (v: boolean) => void; onSubPress?: () => void }) {
  return (
    <View style={{
      backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight,
      padding: 16, marginBottom: 12,
    }}>
      <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, lineHeight: 21 }}>{title}</Text>
      {sub && (
        <Text
          onPress={onSubPress}
          style={{ fontSize: 12.5, color: onSubPress ? colour.primary : colour.textSub, marginTop: 4, lineHeight: 18 }}
        >
          {sub}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
        {[true, false].map((v) => {
          const on = value === v;
          return (
            <TouchableOpacity
              key={String(v)}
              onPress={() => onChange(v)}
              activeOpacity={0.85}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{
                flex: 1, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center",
                borderWidth: 1.5, borderColor: on ? colour.primary : colour.border,
                backgroundColor: on ? colour.primary : colour.white,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: on ? colour.white : colour.text }}>{v ? "Yes" : "No"}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/** Tappable choices in a wrapping row (staff band, entity type). */
export function Choices<T extends string>({
  options, value, onChange,
}: { options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: space.md }}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <TouchableOpacity
            key={o.value}
            onPress={() => onChange(o.value)}
            activeOpacity={0.85}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={{
              paddingHorizontal: 16, height: 42, borderRadius: radius.md, justifyContent: "center",
              borderWidth: 1.5, borderColor: on ? colour.primary : colour.border,
              backgroundColor: on ? colour.primary : colour.white,
            }}
          >
            <Text style={{ fontSize: 14.5, fontWeight: "600", color: on ? colour.white : colour.text }}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** A field that opens a list of the twelve months. month is 1 to 12. */
export function MonthField({ label, month, onChange }: { label: string; month: number; onChange: (m: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 6 }}>{label}</Text>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        activeOpacity={0.85}
        style={{
          flexDirection: "row", alignItems: "center", backgroundColor: colour.white, borderRadius: radius.md,
          borderWidth: 1.5, borderColor: colour.primary, paddingHorizontal: space.md, height: 50,
        }}
      >
        <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: colour.text }}>{MONTHS[month - 1]}</Text>
        <IconSymbol name="chevron.down" size={14} color={colour.textSub} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: "rgba(15,15,30,0.45)", justifyContent: "flex-end" }}>
          <Pressable style={{ backgroundColor: colour.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "70%" }}>
            <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["3xl"] }}>
              {MONTHS.map((m, i) => {
                const on = i + 1 === month;
                return (
                  <TouchableOpacity
                    key={m}
                    onPress={() => { onChange(i + 1); setOpen(false); }}
                    style={{
                      paddingVertical: 14, borderBottomWidth: i === 11 ? 0 : 1, borderBottomColor: colour.borderLight,
                      flexDirection: "row", alignItems: "center",
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 16, fontWeight: on ? "700" : "500", color: on ? colour.primary : colour.text }}>{m}</Text>
                    {on && <IconSymbol name="checkmark" size={16} color={colour.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Step bars at the top of a stepped flow. */
export function StepBars({ count, at }: { count: number; at: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, marginBottom: space.lg }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? colour.primary : colour.borderLight }} />
      ))}
    </View>
  );
}

/** The source line under a SARS rule (brief 5.1). */
export function SourceLine({ source, checked }: { source: string; checked: string }) {
  return (
    <Text style={{ fontSize: 12, color: colour.textSub, marginTop: space.md, lineHeight: 17 }}>
      Source: {source} · Checked on {checked}
    </Text>
  );
}
