// Phase 2, B6: My IRP5s. Every IRP5 for the tax year (one per employer),
// the year's total pay and the tax already taken off, and a way to add
// another. Opened from the employee Home's IRP5s card and Tax paid figure.
import { HomeTile } from "@/components/HomeTile";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { useExpenseStore } from "@/stores/expenseStore";
import { irp5TotalGross, irp5TotalPAYE, useIRP5Store } from "@/stores/irp5Store";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect } from "react";
import { ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const rand = (n: number) => `R ${Math.round(n).toLocaleString("en-ZA")}`;

export default function MyIRP5sScreen() {
  const router = useRouter();
  const { activeTaxYear } = useExpenseStore();
  const { entries, load } = useIRP5Store();

  useEffect(() => { load(); }, [load]);

  const thisYear = entries.filter((e) => e.taxYear === activeTaxYear);
  const gross = irp5TotalGross(entries, activeTaxYear);
  const paye = irp5TotalPAYE(entries, activeTaxYear);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="My IRP5s" subtitle={activeTaxYear} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {thisYear.length === 0 ? (
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.lg,
            borderWidth: 1, borderColor: colour.borderLight,
            padding: 24, alignItems: "center", marginBottom: space.lg,
          }}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: colour.text, textAlign: "center" }}>
              No IRP5 yet
            </Text>
            <Text style={{ fontSize: 13, color: colour.textSub, textAlign: "center", marginTop: 6, lineHeight: 19 }}>
              Your IRP5 is the tax form your employer gives you. Add one for every job you had this tax year.
            </Text>
          </View>
        ) : (
          <>
            {thisYear.map((e) => (
              <HomeTile
                key={e.id}
                icon="doc.text.fill"
                tone="gold"
                title={e.employerName}
                subtitle={e.certificateRef ? `Certificate ${e.certificateRef}` : "IRP5"}
                value={rand(e.grossIncome)}
              />
            ))}
            <View style={{
              backgroundColor: colour.noir, borderRadius: radius.xl,
              padding: 20, marginTop: 4, marginBottom: space.lg,
            }}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: colour.onNoir2 }}>Total pay this year</Text>
              <Text style={{ fontSize: 40, fontWeight: "800", letterSpacing: -1.5, color: colour.onNoir, marginTop: 4 }}>
                {rand(gross)}
              </Text>
              <Text style={{ fontSize: 13.5, color: colour.onNoir2, marginTop: 6 }}>
                Tax already taken off: {rand(paye)}
              </Text>
            </View>
          </>
        )}

        <TouchableOpacity
          onPress={() => router.push("/add-irp5-income" as any)}
          activeOpacity={0.85}
          style={{
            height: 52, borderRadius: radius.pill, backgroundColor: colour.primary,
            alignItems: "center", justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "600", color: colour.white }}>
            {thisYear.length === 0 ? "Add your IRP5" : "Add another IRP5"}
          </Text>
        </TouchableOpacity>
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
