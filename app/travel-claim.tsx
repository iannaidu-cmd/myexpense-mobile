// Phase 2, B5: Your travel claim. Actual costs only (decided 2026-12-10): the
// car costs logged this tax year plus wear and tear (SARS travel allowance
// rule: 7 years, cost capped) × the work share from the logbook, capped at
// the travel allowance on this year's IRP5s. No SARS cost table or rate per km.
// The figure is an estimate until the checklist is complete. Opened from the
// employee Home's Travel claim card. The sums are in lib/travelCheck.ts.
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import type { TravelClaim } from "@/lib/travelCheck";
import { taxDataForYear } from "@/lib/taxRules";
import { loadTravelClaim } from "@/services/travelClaimService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const rand = (n: number) => `R ${Math.round(n).toLocaleString("en-ZA")}`;
const km = (n: number) => Math.round(n).toLocaleString("en-ZA");

function Card({ children }: { children: React.ReactNode }) {
  return (
    <View style={{
      backgroundColor: colour.white, borderRadius: radius.lg,
      borderWidth: 1, borderColor: colour.borderLight, padding: 16, marginBottom: 12,
    }}>
      {children}
    </View>
  );
}

function Row({ label, sub, value, strong }: { label: string; sub?: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8 }}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontSize: 14.5, fontWeight: strong ? "700" : "500", color: colour.text }}>{label}</Text>
        {sub && <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{sub}</Text>}
      </View>
      <Text style={{ fontSize: strong ? 17 : 15, fontWeight: strong ? "800" : "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

function CheckItem({ label, done, onPress }: { label: string; done: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 10 }}
    >
      <View style={{
        width: 22, height: 22, borderRadius: 11,
        backgroundColor: done ? colour.brandTeal : colour.white,
        borderWidth: done ? 0 : 2, borderColor: colour.border,
        alignItems: "center", justifyContent: "center",
      }}>
        {done && <IconSymbol name="checkmark" size={13} color={colour.noir} />}
      </View>
      <Text style={{ flex: 1, fontSize: 14.5, color: colour.text }}>{label}</Text>
      <Text style={{ fontSize: 13, fontWeight: "600", color: done ? colour.textSub : colour.primary }}>
        {done ? "Done" : "Add"}
      </Text>
    </TouchableOpacity>
  );
}

export default function TravelClaimScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { activeTaxYear } = useExpenseStore();
  const travelCap = taxDataForYear(activeTaxYear).travelVehicleCostCap;
  const [claim, setClaim] = useState<TravelClaim | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let live = true;
      setFailed(false);
      loadTravelClaim(user.id, activeTaxYear)
        .then((c) => { if (live) setClaim(c); })
        .catch(() => { if (live) setFailed(true); })
        .finally(() => { if (live) setLoading(false); });
      return () => { live = false; };
    }, [user, activeTaxYear]),
  );

  const body = () => {
    if (loading) return <ActivityIndicator color={colour.primary} style={{ marginTop: 40 }} />;
    if (failed) {
      return (
        <Card>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Couldn't load your travel claim</Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
            Please check your internet connection and try again.
          </Text>
        </Card>
      );
    }
    if (!claim) {
      return (
        <Card>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Check if you can claim travel</Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
            Answer three quick questions for {activeTaxYear} to see if you can claim part of your car costs.
          </Text>
          <TouchableOpacity
            onPress={() => router.replace("/travel-check" as any)}
            activeOpacity={0.85}
            style={{
              marginTop: 14, height: 48, borderRadius: radius.pill, backgroundColor: colour.primary,
              alignItems: "center", justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.white }}>Start the travel check</Text>
          </TouchableOpacity>
        </Card>
      );
    }

    const sharePct = claim.workShare != null ? Math.round(claim.workShare * 100) : null;
    const hasAllowanceItem = claim.cap !== null; // commission earners with no allowance have no cap
    const odometerDone = claim.totalKm > 0 && !claim.isEstimate;
    const checklist = [
      { label: "Odometer readings, 1 March and 28 February", done: odometerDone, route: "/vehicles" },
      { label: "Work trips in your logbook", done: claim.workKm > 0, route: "/mileage-history" },
      { label: "Car costs for the year", done: claim.carCosts > 0, route: "/add-expense-manual" },
      ...claim.vehiclesMissingPrice.map((id) => ({
        label: "Price and date you bought your car, for wear and tear",
        done: false,
        route: `/vehicle-form?id=${id}`,
      })),
      ...(hasAllowanceItem
        ? [{ label: "Travel allowance from your IRP5", done: claim.allowance > 0, route: "/add-irp5-income" }]
        : []),
    ];
    const final = checklist.every((c) => c.done);

    return (
      <>
        <Card>
          {claim.cap === null ? (
            <Row label="Travel allowance" sub="None: you claim against your commission" value="—" />
          ) : (
            <Row
              label="Travel allowance"
              sub={claim.allowance > 0 ? `From your IRP5 (${claim.allowanceCodes.join(", ")})` : "Not on your IRP5 yet"}
              value={claim.allowance > 0 ? rand(claim.allowance) : "—"}
            />
          )}
          <Row
            label="Work share"
            sub={claim.totalKm > 0 ? `${km(claim.workKm)} of ${km(claim.totalKm)} km` : "Add your odometer readings"}
            value={sharePct != null ? `${sharePct}%` : "—"}
          />
        </Card>

        <Card>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Actual costs</Text>
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2, marginBottom: 4 }}>
            What you spent on the car this year.
          </Text>
          <Row label="Fuel, insurance, services and other car costs" value={rand(claim.carCosts)} />
          <Row
            label="Wear and tear"
            sub="Your car's price spread over 7 years"
            value={claim.wearAndTear > 0 ? rand(claim.wearAndTear) : "—"}
          />
          <Row label="Times your work share" value={sharePct != null ? `${sharePct}%` : "—"} />
          <View style={{ height: 1, backgroundColor: colour.borderLight, marginVertical: 4 }} />
          <Row label="Work part of your car costs" value={rand(claim.beforeCap)} strong />
          <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 4, lineHeight: 18 }}>
            {`SARS counts at most R${travelCap.toLocaleString("en-ZA")} of your car's price for ${activeTaxYear}.`}
          </Text>
        </Card>

        <View style={{ backgroundColor: colour.noir, borderRadius: radius.xl, padding: 20, marginBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.onNoir2 }}>Your travel claim</Text>
            {!final && (
              <View style={{ borderRadius: radius.pill, borderWidth: 1, borderColor: colour.onNoir2, paddingHorizontal: 9, paddingVertical: 2 }}>
                <Text style={{ fontSize: 11.5, fontWeight: "700", color: colour.onNoir2 }}>Estimate</Text>
              </View>
            )}
          </View>
          <Text style={{ fontSize: 40, fontWeight: "800", letterSpacing: -1.5, color: colour.onNoir, marginTop: 4 }}>
            {rand(claim.claim)}
          </Text>
          <Text style={{ fontSize: 13.5, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
            {claim.cap === null
              ? "This comes off your taxable income in your estimate."
              : claim.allowance === 0
                ? "Add the travel allowance from your IRP5 to see what you can claim."
                : `${claim.capped ? "Capped at" : "Can be no more than"} your allowance of ${rand(claim.allowance)}. This comes off your taxable income in your estimate.`}
          </Text>
        </View>

        {!final && (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Before your figure is final</Text>
            {checklist.map((c) => (
              <CheckItem key={c.label} label={c.label} done={c.done} onPress={() => router.push(c.route as any)} />
            ))}
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 4 }}>
              Until then, your claim is an estimate.
            </Text>
          </Card>
        )}

        <Text style={{ fontSize: 12.5, color: colour.textSub, textAlign: "center", marginTop: 4, marginBottom: 12 }}>
          Keep your logbook and receipts for five years.
        </Text>

        <TouchableOpacity
          onPress={() => router.push("/mileage-history" as any)}
          activeOpacity={0.85}
          style={{
            height: 52, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colour.border,
            backgroundColor: colour.white, alignItems: "center", justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>See your trip logbook</Text>
        </TouchableOpacity>
      </>
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Your travel claim" subtitle={`Tax year ${activeTaxYear}`} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {body()}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
