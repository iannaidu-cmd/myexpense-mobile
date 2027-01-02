// Phase 2, F12 (Bad debt): write off an invoice that will not be paid.
// Only income the person already added can become a bad debt, and only up to
// what is still open on it (lib/badDebts.ts). Opens from the category picker
// on Add expense ("Bad debts"). Save adds a "Bad debts" expense linked to the
// income, then opens it with the notice "Bad debt saved." Behind phase2_breaks.
import { TextField } from "@/components/CompanyUi";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { badDebtAmountError, incomeName, type BadDebtChoice } from "@/lib/badDebts";
import { fmtShortDate } from "@/lib/sarsDates";
import { badDebtService } from "@/services/badDebtService";
import { countFreeUses } from "@/services/freeUsageService";
import { trackFunnel } from "@/services/funnelService";
import { useAuthStore } from "@/stores/authStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const amountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export default function BadDebtScreen() {
  const router = useRouter();
  const { user, isPremium } = useAuthStore();
  const [choices, setChoices] = useState<BadDebtChoice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [showLimit, setShowLimit] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const list = await badDebtService.choices(user.id);
      setChoices(list);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [user]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const choice = choices?.find((c) => c.income.id === picked) ?? null;
  const value = Number(amount);
  const error = amount.trim() && choice ? badDebtAmountError(value, choice) : null;
  const ok = !!choice && !!amount.trim() && !badDebtAmountError(value, choice);

  const pick = (c: BadDebtChoice) => {
    setPicked(c.income.id);
    setAmount(amountText(c.open));
  };

  const save = async () => {
    if (!user || !choice || !ok) return;
    setSaving(true);
    try {
      if (!isPremium) {
        const count = await countFreeUses(user.id).catch(() => null);
        if (count !== null && count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "expense", limit: FREE_USE_LIMIT, count });
          setShowLimit(true);
          return;
        }
      }
      const saved = await badDebtService.save(user.id, choice, value);
      router.replace(`/expense-detail?id=${saved.id}` as any);
      showNotice({ title: "Bad debt saved.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't save this bad debt", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Bad debt" showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          Only income you already added can become a bad debt.
        </Text>

        {choices === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}

        {failed && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load your income. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}

        {choices && choices.length === 0 && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>No income to write off</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              Add the invoice as income first. When it will not be paid, come back here and pick it.
            </Text>
            <PrimaryButton label="Add income" onPress={() => router.push("/add-income" as any)} />
          </Card>
        )}

        {choices && choices.length > 0 && (
          <>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>
              Which payment will not come in?
            </Text>
            {choices.map((c) => {
              const added = `Added ${fmtShortDate(new Date(`${c.income.date.slice(0, 10)}T00:00:00`))} · ${rand(c.total)}`;
              const sub = c.open < c.total ? `${added} · ${rand(c.open)} still owed` : added;
              return (
                <OptionRow
                  key={c.income.id}
                  option={{ value: c.income.id, title: incomeName(c.income), sub }}
                  selected={picked === c.income.id}
                  onPress={() => pick(c)}
                />
              );
            })}

            {choice && (
              <View style={{ marginTop: space.md }}>
                <TextField
                  label="Amount that will not be paid"
                  hint="Up to the amount of the income you added."
                  error={error}
                  value={amount}
                  onChange={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
                  keyboardType="decimal-pad"
                />
              </View>
            )}

            <PrimaryButton label={saving ? "Saving..." : "Save"} disabled={!ok || saving} onPress={save} />
          </>
        )}
      </ScrollView>

      <ConfirmModal
        visible={showLimit}
        title={FREE_USES_DONE_TITLE}
        message={FREE_USES_DONE_MESSAGE}
        confirmLabel="Upgrade"
        cancelLabel="Not now"
        destructive={false}
        icon="star.fill"
        onConfirm={() => {
          trackFunnel("limit_action", { feature: "expense", action: "upgrade" });
          setShowLimit(false);
          router.push("/paywall-upgrade?from=expense_limit" as any);
        }}
        onCancel={() => {
          trackFunnel("limit_action", { feature: "expense", action: "not_now" });
          setShowLimit(false);
        }}
      />
    </SafeAreaView>
  );
}
