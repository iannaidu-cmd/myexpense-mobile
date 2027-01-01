// Phase 2, extra 2: add rent received (kind=rent) or a cost (kind=cost) for
// one rental property. Rent is saved as income ("Rental Income"), a cost as a
// "Rental property" expense with its SARS rental field. A cost counts as a
// free use, like any expense; rent does not, like any income.
// Behind phase2_breaks.
import { TextField } from "@/components/CompanyUi";
import { ConfirmModal } from "@/components/ConfirmModal";
import { NumberField, OptionRow, PrimaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate, localISODate } from "@/lib/dateInput";
import { RENTAL_COST_TYPES, type RentalField } from "@/lib/rental";
import { validateAmount, validateDate } from "@/lib/validation";
import { countFreeUses } from "@/services/freeUsageService";
import { trackFunnel } from "@/services/funnelService";
import { rentalService, type RentalPropertyRow } from "@/services/rentalService";
import { useAuthStore } from "@/stores/authStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function RentalEntryScreen() {
  const router = useRouter();
  const { id, kind } = useLocalSearchParams<{ id: string; kind: "rent" | "cost" }>();
  const isCost = kind === "cost";
  const { user, isPremium } = useAuthStore();
  const [property, setProperty] = useState<RentalPropertyRow | null>(null);
  const [field, setField] = useState<RentalField | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => isoToDisplayDate(localISODate(new Date())));
  const [what, setWhat] = useState("");
  const [saving, setSaving] = useState(false);
  const [showLimit, setShowLimit] = useState(false);

  useEffect(() => {
    if (!user) return;
    rentalService.list(user.id).then((list) => setProperty(list.find((p) => p.id === id) ?? null)).catch(() => {});
  }, [user, id]);

  const iso = displayDateToISO(date.trim());
  const dateError = date.trim().length === 10 ? validateDate(iso, { fieldName: "Date", allowFuture: false }) : null;
  const amountError = amount.trim() ? validateAmount(amount) : null;
  const needsWhat = isCost && field === "Other";
  const ok =
    !!property && !!amount.trim() && !amountError && date.trim().length === 10 && !dateError &&
    (!isCost || !!field) && (!needsWhat || !!what.trim());

  const save = async () => {
    if (!user || !property || !ok) return;
    setSaving(true);
    try {
      if (isCost && !isPremium) {
        const count = await countFreeUses(user.id).catch(() => null);
        if (count !== null && count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "expense", limit: FREE_USE_LIMIT, count });
          setShowLimit(true);
          return;
        }
      }
      if (isCost) await rentalService.addCost(user.id, property.id, property.name, field!, Number(amount), iso, what);
      else await rentalService.addRent(user.id, property.id, Number(amount), iso, what);
      router.back();
      showNotice({ title: isCost ? "Cost saved." : "Rent saved.", tone: "success" });
    } catch {
      showNotice({ title: isCost ? "Couldn't save this cost" : "Couldn't save this rent", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={isCost ? "Add a cost" : "Add rent received"} subtitle={property?.name} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        {isCost && (
          <>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>What was it for?</Text>
            {RENTAL_COST_TYPES.map((t) => (
              <OptionRow
                key={t.field}
                option={{ value: t.field, title: t.title, sub: t.sub }}
                selected={field === t.field}
                onPress={() => setField(t.field)}
              />
            ))}
          </>
        )}

        <NumberField
          label={isCost ? "Amount you paid" : "Rent you received"}
          hint={isCost ? undefined : "What the tenant paid you. Add each payment, or one amount for several months."}
          value={amount}
          onChange={setAmount}
          prefix="R"
        />
        {amountError && <Text style={{ fontSize: 12.5, color: colour.danger, marginTop: -8, marginBottom: space.md }}>{amountError}</Text>}

        <TextField
          label="Date (DD/MM/YYYY)"
          error={dateError}
          value={date}
          onChange={(t) => setDate(formatDateInputDDMMYYYY(t))}
          keyboardType="number-pad"
          maxLength={10}
        />

        <TextField
          label={needsWhat ? "What was it?" : "Note (optional)"}
          hint={needsWhat ? "SARS asks what other costs were, for example advertising." : undefined}
          value={what}
          onChange={setWhat}
          autoCapitalize="none"
          maxLength={80}
        />

        <PrimaryButton label={saving ? "Saving..." : "Save"} disabled={!ok || saving} onPress={save} />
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
