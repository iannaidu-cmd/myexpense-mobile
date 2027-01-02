// Phase 2, extra 2: one rental property for the tax year. Rent received, the
// costs by type, the profit or loss, and every entry. Add rent, add a cost,
// rename or delete the property. Deleting keeps the rent and costs (they
// move to "Rent not linked to a property"). Behind phase2_breaks.
import { TextField } from "@/components/CompanyUi";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Card, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { propertyNameError, rentalCostTitle, rentalSection } from "@/lib/rental";
import { fmtShortDate } from "@/lib/sarsDates";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { rentalService, type RentalYear } from "@/services/rentalService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Entry = { id: string; kind: "rent" | "cost"; title: string; date: string; amount: number };

const day = (iso: string) => fmtShortDate(new Date(`${iso.slice(0, 10)}T00:00:00`));

export default function RentalPropertyScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [data, setData] = useState<RentalYear | null>(null);
  const [failed, setFailed] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, setRemoving] = useState<Entry | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setData(await rentalService.year(user.id, taxYear));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [user, taxYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const property = data?.properties.find((p) => p.id === id) ?? null;
  const rent = data?.rent.filter((i) => i.rental_property_id === id) ?? [];
  const costs = data?.costs.filter((e) => e.rental_property_id === id) ?? [];
  const section = property ? rentalSection(property, rent, costs) : null;
  const entries: Entry[] = [
    ...rent.map((i) => ({ id: i.id, kind: "rent" as const, title: "Rent received", date: i.date, amount: Number(i.amount) })),
    ...costs.map((e) => ({
      id: e.id, kind: "cost" as const,
      title: e.sars_field === "Other" && e.notes ? e.notes : rentalCostTitle(e.sars_field),
      date: e.expense_date, amount: Number(e.amount),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const nameError = renaming && name.trim() && data ? propertyNameError(name, data.properties, id) : null;

  const rename = async () => {
    if (!user || !property) return;
    try {
      await rentalService.rename(user.id, property.id, name);
      setRenaming(false);
      await load();
      showNotice({ title: "Name changed.", tone: "success" });
    } catch (e) {
      showNotice({ title: "Couldn't change the name", message: e instanceof Error ? e.message : "Please try again.", tone: "problem" });
    }
  };

  const deleteProperty = async () => {
    if (!property) return;
    setConfirmDelete(false);
    try {
      await rentalService.remove(property.id);
      router.back();
      showNotice({ title: "Property deleted.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't delete this property", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  const deleteEntry = async () => {
    const e = removing;
    setRemoving(null);
    if (!e) return;
    try {
      if (e.kind === "rent") await incomeService.deleteIncome(e.id);
      else await expenseService.deleteExpense(e.id);
      await load();
      showNotice({ title: e.kind === "rent" ? "Rent deleted." : "Cost deleted.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't delete this", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={property?.name ?? "Rental property"} subtitle={`Tax year ${taxYear}`} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        {data === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}

        {failed && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load this property. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}

        {data && !property && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>This property was deleted.</Text>
            <SecondaryButton label="Back to your properties" onPress={() => router.back()} />
          </Card>
        )}

        {property && section && (
          <>
            <Card>
              <Row label="Rent received" value={rand(section.income)} />
              {section.rows.map((r) => (
                <Row key={r.field} label={rentalCostTitle(r.field)} value={`- ${rand(r.amount)}`} />
              ))}
              <Row
                label={section.resultRands < 0 ? "Loss" : "Profit"}
                sub={section.resultRands < 0 ? "A loss comes off your other income" : "Added to your other income and taxed"}
                value={rand(Math.abs(section.resultRands))}
                strong
              />
            </Card>

            <PrimaryButton label="Add rent received" onPress={() => router.push(`/rental-entry?id=${property.id}&kind=rent` as any)} />
            <SecondaryButton label="Add a cost" onPress={() => router.push(`/rental-entry?id=${property.id}&kind=cost` as any)} />

            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.xl, marginBottom: space.xs }}>
              Added this tax year
            </Text>
            {entries.length === 0 ? (
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19 }}>Nothing yet. Add the rent you received and what the property cost you.</Text>
            ) : (
              <View style={{
                backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
                paddingHorizontal: space.md,
              }}>
                {entries.map((e, i) => (
                  <View key={`${e.kind}-${e.id}`} style={{
                    flexDirection: "row", alignItems: "center", paddingVertical: 12,
                    borderBottomWidth: i === entries.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight,
                  }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{e.title}</Text>
                      <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{day(e.date)}</Text>
                    </View>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginRight: 10 }}>
                      {e.kind === "cost" ? `- ${rand(e.amount)}` : rand(e.amount)}
                    </Text>
                    <TouchableOpacity onPress={() => setRemoving(e)} accessibilityLabel={`Delete ${e.title}`} hitSlop={10}>
                      <IconSymbol name="trash.fill" size={18} color={colour.textHint} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.xl, marginBottom: space.xs }}>
              Property
            </Text>
            {renaming ? (
              <>
                <TextField label="Name of the property" error={nameError} value={name} onChange={setName} maxLength={80} />
                <PrimaryButton label="Save name" disabled={!name.trim() || !!nameError} onPress={rename} />
                <SecondaryButton label="Cancel" onPress={() => setRenaming(false)} />
              </>
            ) : (
              <>
                <SecondaryButton label="Change the name" onPress={() => { setName(property.name); setRenaming(true); }} />
                <SecondaryButton label="Delete this property" onPress={() => setConfirmDelete(true)} />
              </>
            )}
          </>
        )}
      </ScrollView>

      <ConfirmModal
        visible={confirmDelete}
        title="Delete this property?"
        message="The rent and costs you added stay in your records and tax pack, as rent not linked to a property."
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={deleteProperty}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmModal
        visible={!!removing}
        title={removing?.kind === "rent" ? "Delete this rent?" : "Delete this cost?"}
        message={removing ? `${removing.title}, ${day(removing.date)}, ${rand(removing.amount)}.` : ""}
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={deleteEntry}
        onCancel={() => setRemoving(null)}
      />
    </SafeAreaView>
  );
}
