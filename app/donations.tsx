// Phase 2, B7: Donations. The total given this tax year to organisations that
// issued a section 18A receipt. Saved to the year's estimate (donations_ytd);
// lib/taxLiability.ts allows up to 10% of taxable income before donations.
import { Card, NumberField, PrimaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { showNotice } from "@/components/NoticeHost";
import { safeBack } from "@/lib/navigation";
import { DONATIONS_DEDUCTION_SHARE } from "@/lib/taxRules";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const MAX_AMOUNT = 9999999.99; // lib/validation.ts ceiling for amounts

export default function DonationsScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { activeTaxYear } = useExpenseStore();
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    taxLiabilityService
      .getEstimate(user.id, activeTaxYear)
      .then((e) => { if (e?.donations_ytd) setAmount(String(Number(e.donations_ytd))); })
      .catch(() => {});
  }, [user, activeTaxYear]);

  const value = parseFloat(amount);
  const valid = amount.trim() === "" || (Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT);

  const save = async () => {
    if (!user || !valid) return;
    setSaving(true);
    try {
      await taxLiabilityService.saveDeductionInputs(user.id, activeTaxYear, {
        donations_ytd: amount.trim() === "" ? null : Math.round(value * 100) / 100,
      });
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't save your donations", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Donations" subtitle={activeTaxYear} showBack />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
          <Card>
            <Text style={{ fontSize: 14.5, color: colour.textSub, lineHeight: 21 }}>
              {`Add what you gave this tax year to charities that gave you a section 18A receipt. You can claim up to ${Math.round(DONATIONS_DEDUCTION_SHARE * 100)}% of your taxable income. Anything over that moves to next year.`}
            </Text>
          </Card>
          <NumberField
            label="Total given this tax year"
            hint="Only count donations with a section 18A receipt. Keep the receipts for five years."
            value={amount}
            onChange={setAmount}
            prefix="R"
          />
          {!valid && (
            <Text style={{ fontSize: 13, color: colour.danger, marginBottom: space.sm }}>
              Please enter an amount up to R9,999,999.99.
            </Text>
          )}
          <PrimaryButton label={saving ? "Saving…" : "Save"} disabled={!valid || saving} onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
      <MXTabBar />
    </SafeAreaView>
  );
}
