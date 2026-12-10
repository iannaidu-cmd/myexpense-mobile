// Phase 2, B7: Retirement and medical. What the employee saved for retirement
// this tax year (through work on their IRP5s, plus their own RA) with the
// s11F limit, and their medical aid (members and what was paid). The amounts
// are changed on the tax details screen (app/tax-liability-inputs.tsx).
import { Card, PrimaryButton, rand, Row } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { annualMedicalContributions, medicalTotals } from "@/lib/itr12Summary";
import { taxDataForYear } from "@/lib/taxRules";
import { expenseService } from "@/services/expenseService";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useIRP5Store } from "@/stores/irp5Store";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function RetirementMedicalScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { activeTaxYear } = useExpenseStore();
  const { entries, load: loadIRP5 } = useIRP5Store();
  const [ownRA, setOwnRA] = useState(0);
  const [medicalPaid, setMedicalPaid] = useState(0);
  const [dependants, setDependants] = useState(0);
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
        setOwnRA(Number(est?.retirement_annuity_contributions ?? 0));
        setMedicalPaid(annualMedicalContributions(medicalTotals(expenses), profile?.medical_aid_monthly));
        setDependants(profile?.medical_aid_dependants ?? 0);
      })()
        .catch(() => { if (live) setFailed(true); })
        .finally(() => { if (live) setLoading(false); });
      return () => { live = false; };
    }, [user, activeTaxYear, loadIRP5]),
  );

  const fromWork = entries
    .filter((e) => e.taxYear === activeTaxYear)
    .reduce((t, e) => t + e.pensionContributions, 0);
  const total = fromWork + ownRA;
  const cap = taxDataForYear(activeTaxYear).raDeductionAnnualCap;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Retirement and medical" subtitle={activeTaxYear} showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {loading ? (
          <ActivityIndicator color={colour.primary} style={{ marginTop: 40 }} />
        ) : failed ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Couldn&apos;t load these amounts</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
              Please check your internet connection and try again.
            </Text>
          </Card>
        ) : (
          <>
            <Card>
              <Row label="You saved for retirement" value={total > 0 ? rand(total) : "—"} strong />
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: 2 }}>
                {total > 0
                  ? `${rand(fromWork)} through work and ${rand(ownRA)} in your own RA.`
                  : "Nothing added yet. Money your employer takes off for a pension or provident fund is on your IRP5."}
              </Text>
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: 8 }}>
                {`You can claim up to 27.5% of your income, to a maximum of R${cap.toLocaleString("en-ZA")} a year.`}
              </Text>
            </Card>
            <Card>
              <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>On your medical aid</Text>
              <Row label="Members" value={dependants === 0 ? "You" : `You + ${dependants}`} />
              <Row label="Paid this year" value={medicalPaid > 0 ? rand(medicalPaid) : "—"} />
            </Card>
            <PrimaryButton label="Change these amounts" onPress={() => router.push("/tax-liability-inputs" as any)} />
          </>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
