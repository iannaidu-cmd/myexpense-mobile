// "Mark as paid" for provisional tax and TT02 payments. Used by the company
// provisional tax screen (C14) and the personal turnover tax summary (F3).
import { TextField } from "@/components/CompanyUi";
import { DateRow } from "@/components/DateRow";
import { OptionRow, PrimaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { localISODate } from "@/lib/dateInput";
import { colour, space } from "@/tokens";
import React, { useState } from "react";
import { ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export type PaidPeriod = 1 | 2 | 3;

export interface ExistingPayment {
  period: number;
  amount: number;
  paid_on: string;
  payment_reference: string | null;
}

export function MarkAsPaid({
  period, choices, hint, suggested, existing, onBack, onSave,
}: {
  period: PaidPeriod;
  /** The payments to choose from, in order. */
  choices: { period: PaidPeriod; title: string }[];
  /** Under the reference field. */
  hint: string;
  suggested: number;
  existing: ExistingPayment | null;
  onBack: () => void;
  onSave: (v: { period: PaidPeriod; amount: number; paidOn: string; reference: string | null }) => Promise<void>;
}) {
  const [which, setWhich] = useState<PaidPeriod>(period);
  const [amount, setAmount] = useState(String(Math.round(existing?.amount ?? suggested) || ""));
  const [paidOn, setPaidOn] = useState(existing?.paid_on ?? localISODate(new Date()));
  const [reference, setReference] = useState(existing?.payment_reference ?? "");
  const [saving, setSaving] = useState(false);
  const value = Number(amount);
  const ok = Number.isFinite(value) && value > 0 && value <= 9_999_999_999.99;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Mark as paid" showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>Which payment</Text>
        {choices.map((c) => (
          <OptionRow
            key={c.period}
            option={{ value: c.period, title: c.title }}
            selected={which === c.period}
            onPress={() => setWhich(c.period)}
          />
        ))}
        <View style={{ height: space.sm }} />
        <TextField
          label="Amount paid"
          value={amount}
          onChange={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <DateRow label="Date paid" value={paidOn} onChange={setPaidOn} />
        <View style={{ height: space.md }} />
        <TextField
          label="SARS payment reference"
          hint={hint}
          value={reference}
          onChange={setReference}
          autoCapitalize="characters"
          maxLength={40}
        />
        <PrimaryButton
          label={saving ? "Saving..." : "Save"}
          disabled={!ok || saving}
          onPress={async () => {
            setSaving(true);
            try {
              await onSave({ period: which, amount: value, paidOn, reference: reference || null });
            } catch {
              showNotice({ title: "Couldn't save the payment", message: "Please check your internet connection and try again." });
            } finally {
              setSaving(false);
            }
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
