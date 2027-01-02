// Phase 2, brief phase 6 (F4 to F11): one tax break, explained. Opened from
// the Tax breaks list (app/government-concessions.tsx) with ?id=. The words
// and amounts come from lib/taxBreaks.ts. Where MyExpense holds the person's
// own figures (retirement savings, a home office) they are shown here, and
// where the app has a screen to act on, the card links to it.
import { SourceLine } from "@/components/CompanyUi";
import { Card, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { isEnabled } from "@/lib/featureFlags";
import { safeBack } from "@/lib/navigation";
import { getActiveCompanyId } from "@/lib/workspace";
import { taxBreakDetail, type TaxBreakId } from "@/lib/taxBreaks";
import { taxDataForYear } from "@/lib/taxRules";
import { homeOfficeService } from "@/services/homeOfficeService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useIRP5Store } from "@/stores/irp5Store";
import { colour, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Linking, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const DETAIL_IDS: Exclude<TaxBreakId, "turnover">[] = [
  "equipment",
  "small_company",
  "inner_city",
  "retirement",
  "tax_free_savings",
  "working_abroad",
  "selling_home",
  "gifts",
  "estate",
];

export default function TaxBreakScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const user = useAuthStore((s) => s.user);
  const side = useSideRole();
  const activeTaxYear = useExpenseStore((s) => s.activeTaxYear);
  const { entries, load: loadIRP5 } = useIRP5Store();

  const breakId = DETAIL_IDS.find((d) => d === id);
  const [hasHomeOffice, setHasHomeOffice] = useState(false);
  const [ownRA, setOwnRA] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!user || !breakId) return;
      let live = true;
      if (breakId === "selling_home") {
        homeOfficeService
          .getSetting(user.id)
          .then((s) => { if (live) setHasHomeOffice(!!s); })
          .catch(() => {});
      }
      if (breakId === "retirement") {
        loadIRP5().catch(() => {});
        taxLiabilityService
          .getEstimate(user.id, activeTaxYear)
          .then((est) => { if (live) setOwnRA(Number(est?.retirement_annuity_contributions ?? 0)); })
          .catch(() => { if (live) setOwnRA(null); });
      }
      return () => { live = false; };
    }, [user, breakId, activeTaxYear, loadIRP5]),
  );

  if (!breakId) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Tax breaks" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 14.5, color: colour.textSub }}>
          This tax break could not be found.
        </Text>
      </SafeAreaView>
    );
  }

  const d = taxBreakDetail(breakId, { hasHomeOffice });

  // The person's own retirement figures for this tax year (F7).
  const fromWork = entries
    .filter((e) => e.taxYear === activeTaxYear)
    .reduce((t, e) => t + e.pensionContributions, 0);
  const saved = fromWork + (ownRA ?? 0);
  const yearCap = taxDataForYear(activeTaxYear).raDeductionAnnualCap;

  const action: { label: string; onPress: () => void } | null =
    breakId === "small_company" && isEnabled("phase2_company")
      ? { label: "Run your business through a company?", onPress: () => router.push("/company-setup" as any) }
      : breakId === "working_abroad" && side === "employee" && isEnabled("phase2_employee")
        ? { label: "Add my time abroad", onPress: () => router.push("/working-abroad" as any) }
        : breakId === "retirement"
          ? { label: "Add contributions", onPress: () => router.push("/tax-liability-inputs" as any) }
          : breakId === "equipment" && side === "self_employed" && isEnabled("phase2_breaks") && !getActiveCompanyId()
            ? { label: "See things you own", onPress: () => router.push("/assets" as any) }
          : breakId === "selling_home" && isEnabled("phase2_breaks") && !getActiveCompanyId()
            ? { label: "Add something you sold", onPress: () => router.push("/things-sold" as any) }
          : breakId === "equipment"
            ? { label: "See my equipment", onPress: () => router.push("/category-breakdown" as any) }
            : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={d.title} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {breakId === "retirement" && (
          <Card>
            <Row label={`You saved for retirement in ${activeTaxYear}`} value={saved > 0 ? rand(saved) : "–"} strong />
            <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: 2 }}>
              {saved > 0
                ? `${rand(fromWork)} through work and ${rand(ownRA ?? 0)} in your own retirement annuity.`
                : "Nothing added yet. Money your employer takes off for a pension or provident fund is on your IRP5."}
            </Text>
            <Row label="Most you can claim in a year" value={rand(yearCap)} />
          </Card>
        )}

        {d.figures.length > 0 && (
          <Card>
            {d.figures.map((f, i) => (
              <React.Fragment key={i}>
                <Row label={f.label} value={f.value} strong />
                {f.sub ? (
                  <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: 2, marginBottom: 6 }}>
                    {f.sub}
                  </Text>
                ) : null}
              </React.Fragment>
            ))}
          </Card>
        )}

        <Card>
          {d.points.map((p, i) => (
            <Text
              key={i}
              style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, marginTop: i === 0 ? 0 : space.sm }}
            >
              {p}
            </Text>
          ))}
          <SourceLine source={d.source} checked={d.checked} />
        </Card>

        {action && <PrimaryButton label={action.label} onPress={action.onPress} />}
        <SecondaryButton label={d.linkLabel} onPress={() => Linking.openURL(d.url)} />
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
