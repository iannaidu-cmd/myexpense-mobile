import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { TermsKeyPoints } from "@/components/TermsKeyPoints";
import { TERMS_LAST_UPDATED } from "@/constants/legal";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Shown by components/AuthGate.tsx to every signed-in user who has not
// accepted the current terms (constants/legal.ts TERMS_VERSION): people who
// never accepted, and people who accepted an older version. The main points
// are shown here, before the tick box, so the important terms are brought to
// the user's attention before they agree (Consumer Protection Act s49).
export default function TermsAcceptScreen() {
  const router = useRouter();
  const { acceptTerms, acceptedOlderTerms, signOut } = useAuthStore();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleContinue = async () => {
    if (!agreed) return;
    setSaving(true);
    try {
      await acceptTerms();
      router.replace("/(tabs)");
    } catch {
      showNotice({ title: "Couldn't save that", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space["2xl"], paddingBottom: space.xl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ alignItems: "center", marginBottom: space.lg }}>
          <IconSymbol name="doc.text.fill" size={36} color={colour.primary} />
        </View>

        <Text style={{
          fontSize: 28, fontWeight: "800", color: colour.text,
          textAlign: "center", letterSpacing: -0.8, marginBottom: space.sm,
        }}>
          {acceptedOlderTerms ? "We've updated our terms" : "Before you continue"}
        </Text>
        <Text style={{
          ...typography.bodyM, color: colour.textSub,
          textAlign: "center", lineHeight: 22, marginBottom: space.xl,
        }}>
          {acceptedOlderTerms
            ? `Our terms of service changed on ${TERMS_LAST_UPDATED}. Please read the main points and accept the new terms to keep using MyExpense.`
            : "Please read the main points and accept our terms of service and privacy policy to use MyExpense."}
        </Text>

        <TermsKeyPoints />

        {/* Links */}
        <View style={{
          backgroundColor: colour.bgCard, borderRadius: radius.xl,
          borderWidth: 1, borderColor: colour.border,
          overflow: "hidden", marginBottom: space.xl,
        }}>
          <TouchableOpacity
            onPress={() => router.push("/terms" as any)}
            style={{
              flexDirection: "row", alignItems: "center",
              padding: space.lg,
              borderBottomWidth: 1, borderBottomColor: colour.border,
            }}
          >
            <View style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", marginRight: space.md }}>
              <IconSymbol name="doc.text.fill" size={16} color={colour.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typography.labelM, color: colour.text }}>Terms of service</Text>
              <Text style={{ ...typography.caption, color: colour.textSub, marginTop: 2 }}>
                The full terms, updated {TERMS_LAST_UPDATED}
              </Text>
            </View>
            <Text style={{ color: colour.textSub, fontSize: 18 }}>›</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push("/privacy" as any)}
            style={{ flexDirection: "row", alignItems: "center", padding: space.lg }}
          >
            <View style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", marginRight: space.md }}>
              <IconSymbol name="lock.shield.fill" size={16} color={colour.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typography.labelM, color: colour.text }}>Privacy policy</Text>
              <Text style={{ ...typography.caption, color: colour.textSub, marginTop: 2 }}>
                How we handle your data (POPIA)
              </Text>
            </View>
            <Text style={{ color: colour.textSub, fontSize: 18 }}>›</Text>
          </TouchableOpacity>
        </View>

        {/* Checkbox row */}
        <TouchableOpacity
          onPress={() => setAgreed((v) => !v)}
          activeOpacity={0.7}
          style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: space.xs }}
        >
          <View style={{
            width: 22, height: 22, borderRadius: 6, marginTop: 1,
            borderWidth: 2,
            borderColor: agreed ? colour.primary : colour.border,
            backgroundColor: agreed ? colour.primary : colour.white,
            alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            {agreed && <IconSymbol name="checkmark" size={12} color={colour.white} />}
          </View>
          <Text style={{ ...typography.bodyS, color: colour.text, flex: 1, lineHeight: 20 }}>
            I have read and agree to the{" "}
            <Text style={{ color: colour.primary, fontWeight: "600" }} onPress={() => router.push("/terms" as any)}>
              terms of service
            </Text>
            {" "}and{" "}
            <Text style={{ color: colour.primary, fontWeight: "600" }} onPress={() => router.push("/privacy" as any)}>
              privacy policy
            </Text>
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleContinue}
          disabled={!agreed || saving}
          activeOpacity={0.85}
          style={{
            backgroundColor: agreed ? colour.primary : colour.surface2,
            borderRadius: radius.pill,
            height: 54,
            alignItems: "center",
            justifyContent: "center",
            marginTop: space.xl,
          }}
        >
          {saving ? (
            <ActivityIndicator color={colour.white} />
          ) : (
            <Text style={{ ...typography.btnL, color: agreed ? colour.white : colour.textSub }}>
              Agree and continue
            </Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => signOut().catch(() => {})}
          style={{ alignItems: "center", paddingVertical: space.lg }}
        >
          <Text style={{ ...typography.bodyS, color: colour.textSub }}>
            Not now, sign me out
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}
