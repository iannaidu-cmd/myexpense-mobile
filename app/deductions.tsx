// Phase 2, B7: Deductions. Things that can lower the income an employee pays
// tax on, each with the amount entered so far: retirement savings (IRP5 4001
// plus RA), the medical scheme credit, home office (an eligibility check),
// section 18A donations and working abroad (B7b). Opened from the employee
// Home card and the Deductions tab. Limits come from lib/taxRules.ts.
import { Card, ListRow, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { medicalSchemeFeesCredit } from "@/lib/itr12Summary";
import { foreignEmploymentExemption } from "@/lib/workingAbroad";
import { expenseService } from "@/services/expenseService";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useIRP5Store } from "@/stores/irp5Store";
import { colour, space } from "@/tokens";
import type { TaxLiabilityEstimate } from "@/types/database";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const familyLine = (dependants: number) =>
  dependants === 0 ? "Just you" : `You and ${dependants} family member${dependants === 1 ? "" : "s"}`;

export default function DeductionsScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { activeTaxYear } = useExpenseStore();
  const { entries, load: loadIRP5 } = useIRP5Store();
  const [estimate, setEstimate] = useState<TaxLiabilityEstimate | null>(null);
  const [medicalCredit, setMedicalCredit] = useState(0);
  const [dependants, setDependants] = useState(0);
  const [hasMedicalAid, setHasMedicalAid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let live = true;
      setFailed(false);
      (async () => {
        await loadIRP5();
        const [est, profile, expenses] = await Promise.all([
          taxLiabilityService.getEstimate(user.id, activeTaxYear),
          profileService.getProfile(user.id),
          expenseService.getExpenses(user.id, activeTaxYear),
        ]);
        if (!live) return;
        const deps = profile?.medical_aid_dependants ?? 0;
        const credit = medicalSchemeFeesCredit(expenses, profile?.medical_aid_monthly, deps, activeTaxYear);
        setEstimate(est);
        setDependants(deps);
        setMedicalCredit(credit);
        setHasMedicalAid(credit > 0);
      })()
        .catch(() => { if (live) setFailed(true); })
        .finally(() => { if (live) setLoading(false); });
      return () => { live = false; };
    }, [user, activeTaxYear, loadIRP5]),
  );

  const fromWork = entries
    .filter((e) => e.taxYear === activeTaxYear)
    .reduce((t, e) => t + e.pensionContributions, 0);
  const retirement = fromWork + Number(estimate?.retirement_annuity_contributions ?? 0);
  const donations = Number(estimate?.donations_ytd ?? 0);
  const abroadAnswered = estimate?.days_abroad != null;
  const abroad = foreignEmploymentExemption({
    daysAbroad: estimate?.days_abroad ?? null,
    longestStretch: estimate?.longest_stretch_abroad ?? null,
    foreignIncome: estimate?.foreign_employment_income != null ? Number(estimate.foreign_employment_income) : null,
  });

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Deductions" subtitle={activeTaxYear} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Text style={{ fontSize: 14.5, color: colour.textSub, marginBottom: space.md, lineHeight: 20 }}>
          Things that can lower the income you pay tax on this year.
        </Text>
        {loading ? (
          <ActivityIndicator color={colour.primary} style={{ marginTop: 40 }} />
        ) : failed ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Couldn&apos;t load your deductions</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
              Please check your internet connection and try again.
            </Text>
          </Card>
        ) : (
          <Card style={{ paddingVertical: 2 }}>
            <ListRow
              title="Retirement fund contributions"
              sub="Pension, provident, RA"
              value={retirement > 0 ? rand(retirement) : undefined}
              onPress={() => router.push("/retirement-medical" as any)}
            />
            <ListRow
              title="Medical scheme credits"
              sub={hasMedicalAid ? familyLine(dependants) : "Add your medical aid"}
              value={medicalCredit > 0 ? rand(medicalCredit) : undefined}
              onPress={() => router.push("/retirement-medical" as any)}
            />
            <ListRow
              title="Home office"
              sub="Check if you can claim"
              onPress={() => router.push("/home-office-check" as any)}
            />
            <ListRow
              title="Donations"
              sub="With a section 18A slip"
              value={donations > 0 ? rand(donations) : undefined}
              onPress={() => router.push("/donations" as any)}
            />
            <ListRow
              title="Working abroad"
              sub={abroadAnswered ? (abroad.qualifies ? "May be tax-free" : "Does not qualify") : "Days outside South Africa"}
              value={abroad.exempt > 0 ? rand(abroad.exempt) : undefined}
              onPress={() => router.push("/working-abroad" as any)}
              last
            />
          </Card>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
