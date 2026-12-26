// ─── How you earn (Phase 2, A4) ───────────────────────────────────────────────
// The same choices as the welcome screen, with the current one selected.
// Saving changes profiles.earning_type (and the matching work_type, see
// lib/roles.ts), then goes to the new Home. Records are never deleted; only
// what the app shows changes.
// Opens from Me > How you earn.
// ─────────────────────────────────────────────────────────────────────────────

import { EarningChoiceCard } from "@/components/EarningChoiceCard";
import { MXBackHeader } from "@/components/MXBackHeader";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { EARNING_CHOICES, effectiveEarningType, pickableEarningTypes, type EarningType } from "@/lib/roles";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useVehicleStore } from "@/stores/vehicleStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

export default function RoleChangeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, earningType, setEarningType } = useAuthStore();
  const current = effectiveEarningType(earningType);
  const [selected, setSelected] = useState<EarningType>(current);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const save = async () => {
    if (!user || saving) return;
    if (selected === current) {
      router.dismissTo("/(tabs)" as any);
      return;
    }
    setSaving(true);
    try {
      await setEarningType(selected);
      // work_type decides whether vehicle costs can be claimed, so recompute
      // wear & tear and the Home estimate, as My profile does.
      useVehicleStore.getState().syncWearAndTear(user.id, useExpenseStore.getState().activeTaxYear);
      setSavedNotice(EARNING_CHOICES[selected].savedNotice());
      timer.current = setTimeout(() => router.dismissTo("/(tabs)" as any), 1400);
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXBackHeader title="How you earn" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: space.xl }} showsVerticalScrollIndicator={false}>
        <Text style={{ fontSize: 28, fontWeight: "800", letterSpacing: -0.9, lineHeight: 33, color: colour.text, marginTop: 8, marginBottom: 14 }}>
          How do you earn your income?
        </Text>

        <View style={{ gap: 10 }} accessibilityRole="radiogroup">
          {pickableEarningTypes().map((t) => (
            <EarningChoiceCard key={t} type={t} selected={selected === t} onPress={() => setSelected(t)} />
          ))}
        </View>

        <View
          style={{
            flexDirection: "row",
            gap: 10,
            alignItems: "flex-start",
            backgroundColor: colour.white,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colour.borderLight,
            padding: 14,
            marginTop: 12,
          }}
        >
          <IconSymbol name="lock.shield.fill" size={16} color={colour.primary} />
          <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colour.textMid, fontWeight: "500" }}>
            Your records stay as they are. Only what you see changes.
          </Text>
        </View>

        {savedNotice && (
          <View
            accessibilityLiveRegion="polite"
            style={{
              flexDirection: "row",
              gap: 10,
              alignItems: "center",
              backgroundColor: colour.noir,
              borderRadius: radius.md,
              padding: 14,
              marginTop: 12,
            }}
          >
            <IconSymbol name="checkmark" size={14} color={colour.brandTeal} />
            <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, color: colour.onNoir, fontWeight: "600" }}>{savedNotice}</Text>
          </View>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 12) + 8 }}>
        <TouchableOpacity
          onPress={save}
          disabled={saving || !!savedNotice}
          activeOpacity={0.85}
          style={{
            height: 54,
            borderRadius: radius.pill,
            backgroundColor: colour.white,
            borderWidth: 1,
            borderColor: colour.border,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {saving ? (
            <ActivityIndicator color={colour.primary} />
          ) : (
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Save</Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
