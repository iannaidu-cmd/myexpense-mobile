// Phase 2, extra 2: rental property. The person's properties for the tax year
// with rent, costs and the profit or loss on each, and a way to add one.
// Opens from Tax breaks ("Money from a property"). Rules in lib/rental.ts.
// Behind phase2_breaks; never shown with a company open.
import { TextField } from "@/components/CompanyUi";
import { Card, ListRow, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { NOT_LINKED_NAME, propertyNameError, rentalResultLabel } from "@/lib/rental";
import { rentalService, type RentalYear } from "@/services/rentalService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function RentalPropertiesScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [data, setData] = useState<RentalYear | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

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

  const nameError = name.trim() && data ? propertyNameError(name, data.properties) : null;

  const add = async () => {
    if (!user || !data || propertyNameError(name, data.properties)) return;
    setSaving(true);
    try {
      const p = await rentalService.create(user.id, name);
      setName("");
      setAdding(false);
      router.push(`/rental-property?id=${p.id}` as any);
      showNotice({ title: "Property added.", tone: "success" });
    } catch (e) {
      showNotice({ title: "Couldn't add this property", message: e instanceof Error ? e.message : "Please try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  const sectionFor = (id: string | null) => data?.sections.find((s) => s.propertyId === id) ?? null;
  const loose = sectionFor(null);
  const totalResult = (data?.sections ?? []).reduce((s, x) => s + x.resultRands, 0);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Rental property" subtitle={`Tax year ${taxYear}`} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          Rent you earn is taxed, but the costs of the property come off it first. Add each property, then the rent and costs for it. Your tax pack lists each one the way SARS asks.
        </Text>

        {data === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}

        {failed && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load your properties. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}

        {data && data.sections.length > 0 && (
          <Card>
            <Row
              label={totalResult < 0 ? "Loss from rent this year" : "Profit from rent this year"}
              sub="Rent less costs, all properties"
              value={rand(Math.abs(totalResult))}
              strong
            />
          </Card>
        )}

        {data && data.properties.length > 0 && (
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
            paddingHorizontal: space.md, marginTop: space.md,
          }}>
            {data.properties.map((p, i) => {
              const s = sectionFor(p.id);
              return (
                <ListRow
                  key={p.id}
                  title={p.name}
                  sub={s ? `Rent ${rand(s.income)} · costs ${rand(s.totalRands)}` : "Nothing added this tax year"}
                  value={s ? rentalResultLabel(s.resultRands) : undefined}
                  onPress={() => router.push(`/rental-property?id=${p.id}` as any)}
                  last={i === data.properties.length - 1}
                />
              );
            })}
          </View>
        )}

        {loose && (
          <Card style={{ marginTop: space.md }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{NOT_LINKED_NAME}</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              {rand(loose.income)} of rent added on Add income{loose.totalRands > 0 ? `, and ${rand(loose.totalRands)} of costs,` : ""} is not linked to a property. It is still in your tax pack, as one group.
            </Text>
          </Card>
        )}

        {data && data.properties.length === 0 && !adding && (
          <Card style={{ marginTop: space.md }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>No properties yet</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              Add a property you rent out, such as a flat, a house or a room.
            </Text>
          </Card>
        )}

        {data && (adding ? (
          <View style={{ marginTop: space.lg }}>
            <TextField
              label="Name of the property"
              hint="For example its street address, or Flat in Durban."
              error={nameError}
              value={name}
              onChange={setName}
              maxLength={80}
            />
            <PrimaryButton label={saving ? "Adding..." : "Add property"} disabled={!name.trim() || !!nameError || saving} onPress={add} />
            <SecondaryButton label="Cancel" onPress={() => { setAdding(false); setName(""); }} />
          </View>
        ) : (
          <PrimaryButton label="Add a property" onPress={() => setAdding(true)} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
