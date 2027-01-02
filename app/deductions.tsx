// Phase 2, B7: Deductions. Things that can lower the income an employee pays
// tax on, each with the amount entered so far: retirement savings (IRP5 4001
// plus RA), the medical scheme credit, home office (an eligibility check),
// section 18A donations and working abroad (B7b). Opened from the employee
// Home card and the Deductions tab. Limits come from lib/taxRules.ts.
//
// Layout: a dark summary of what is counted so far (what lowers the income
// taxed, and what comes off the tax itself), then the items with an amount
// under "Counted so far" and the rest under "Worth checking".
import { Card, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { BrandIcon, type BrandIconName } from "@/components/ui/BrandIcon";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { medicalSchemeFeesCredit } from "@/lib/itr12Summary";
import { heroPaletteFor } from "@/lib/roles";
import { foreignEmploymentExemption } from "@/lib/workingAbroad";
import { expenseService } from "@/services/expenseService";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useIRP5Store } from "@/stores/irp5Store";
import { colour, radius, space } from "@/tokens";
import type { TaxLiabilityEstimate } from "@/types/database";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const familyLine = (dependants: number) =>
  dependants === 0 ? "Just you" : `You and ${dependants} family member${dependants === 1 ? "" : "s"}`;

type Item = {
  key: string;
  title: string;
  sub: string;
  amount: number;
  /** Lowers the income taxed, or comes off the tax itself. */
  lowers: "income" | "tax";
  /** Shown instead of an amount while nothing is counted. */
  action: "Add" | "Check";
  icon: BrandIconName;
  tileBg: string;
  iconColour: string;
  route: string;
  /** Name in the summary card's list. */
  short: string;
};

function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.length} items`;
}

export default function DeductionsScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const side = useSideRole();
  const palette = heroPaletteFor(side);
  const { activeTaxYear } = useExpenseStore();
  const { entries, load: loadIRP5 } = useIRP5Store();
  const [estimate, setEstimate] = useState<TaxLiabilityEstimate | null>(null);
  const [medicalCredit, setMedicalCredit] = useState(0);
  const [homeOffice, setHomeOffice] = useState(0);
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
        const [est, profile, expenses, totals] = await Promise.all([
          taxLiabilityService.getEstimate(user.id, activeTaxYear),
          profileService.getProfile(user.id),
          expenseService.getExpenses(user.id, activeTaxYear),
          expenseService.getTotals(user.id, activeTaxYear, false),
        ]);
        if (!live) return;
        const deps = profile?.medical_aid_dependants ?? 0;
        const credit = medicalSchemeFeesCredit(expenses, profile?.medical_aid_monthly, deps, activeTaxYear);
        setEstimate(est);
        setDependants(deps);
        setMedicalCredit(credit);
        setHasMedicalAid(credit > 0);
        setHomeOffice(totals.homeOfficeDeductions ?? 0);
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

  const items: Item[] = [
    {
      key: "retirement", title: "Retirement fund contributions", sub: "Pension, provident, RA",
      amount: retirement, lowers: "income", action: "Add", short: "Retirement funds",
      icon: "coins", tileBg: colour.primary, iconColour: colour.white, route: "/retirement-medical",
    },
    {
      key: "medical", title: "Medical scheme credits", sub: hasMedicalAid ? familyLine(dependants) : "Add your medical aid",
      amount: medicalCredit, lowers: "tax", action: "Add", short: "Medical credits",
      icon: "medical", tileBg: colour.brandTeal, iconColour: colour.noir, route: "/retirement-medical",
    },
    {
      key: "home", title: "Home office", sub: homeOffice > 0 ? "From your home office costs" : "Check if you can claim",
      amount: homeOffice, lowers: "income", action: "Check", short: "Home office",
      icon: "house", tileBg: colour.gold, iconColour: colour.noir, route: "/home-office-check",
    },
    {
      key: "donations", title: "Donations", sub: "With a section 18A slip",
      amount: donations, lowers: "income", action: "Add", short: "Donations",
      icon: "gift", tileBg: colour.primary, iconColour: colour.white, route: "/donations",
    },
    {
      key: "abroad", title: "Working abroad",
      sub: abroadAnswered ? (abroad.qualifies ? "May be tax-free" : "Does not qualify") : "Days outside South Africa",
      amount: abroad.exempt, lowers: "income", action: "Check", short: "Working abroad",
      icon: "plane", tileBg: colour.brandTeal, iconColour: colour.noir, route: "/working-abroad",
    },
  ];
  const counted = items.filter((i) => i.amount > 0);
  const toCheck = items.filter((i) => i.amount <= 0);
  const incomeItems = counted.filter((i) => i.lowers === "income");
  const lowersIncome = incomeItems.reduce((t, i) => t + i.amount, 0);
  const lowersTax = medicalCredit;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Deductions" subtitle={activeTaxYear} showBack />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: 4, paddingBottom: space["5xl"], gap: 10 }}>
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
          <>
            {/* Summary */}
            <View style={{ overflow: "hidden", backgroundColor: palette.bg, borderRadius: 26, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 18 }}>
              <View style={{ position: "absolute", right: -80, top: -95, width: 180, height: 180, borderRadius: 90, backgroundColor: palette.large, opacity: 0.75 }} />
              <View style={{ position: "absolute", left: -60, bottom: -80, width: 160, height: 160, borderRadius: 80, backgroundColor: palette.small, opacity: 0.9 }} />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: palette.dot }} />
                <Text style={{ fontSize: 15, fontWeight: "500", color: colour.onNoir2 }}>Counted so far</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: colour.onNoir2, marginLeft: 4 }}>Estimate</Text>
              </View>
              {counted.length === 0 ? (
                <Text style={{ fontSize: 14, color: colour.onNoir2, marginTop: 12, lineHeight: 20 }}>
                  Nothing counted yet. Add what you&apos;ve paid below and it shows here.
                </Text>
              ) : (
                <View style={{ flexDirection: "row", marginTop: 12 }}>
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text style={{ fontSize: 13, color: colour.onNoir2 }}>Lowers your income</Text>
                    <Text style={{ fontSize: 26, fontWeight: "800", marginTop: 4, color: colour.brandTeal, letterSpacing: -0.5 }}>
                      {rand(lowersIncome)}
                    </Text>
                    <Text style={{ fontSize: 12, color: colour.onNoir2, marginTop: 2 }}>
                      {incomeItems.length > 0 ? joinNames(incomeItems.map((i) => i.short)) : "Nothing yet"}
                    </Text>
                  </View>
                  <View style={{ flex: 1, paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: "rgba(255,255,255,0.14)" }}>
                    <Text style={{ fontSize: 13, color: colour.onNoir2 }}>Lowers your tax</Text>
                    <Text style={{ fontSize: 26, fontWeight: "800", marginTop: 4, color: colour.brandTeal, letterSpacing: -0.5 }}>
                      {rand(lowersTax)}
                    </Text>
                    <Text style={{ fontSize: 12, color: colour.onNoir2, marginTop: 2 }}>
                      {lowersTax > 0 ? "Medical credits" : "Nothing yet"}
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {counted.length > 0 && <SectionLabel text="Counted so far" />}
            {counted.map((i) => <Tile key={i.key} item={i} onPress={() => router.push(i.route as any)} />)}
            {toCheck.length > 0 && <SectionLabel text="Worth checking" />}
            {toCheck.map((i) => <Tile key={i.key} item={i} onPress={() => router.push(i.route as any)} />)}
          </>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}

function SectionLabel({ text }: { text: string }) {
  return (
    <Text style={{ fontSize: 12, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", color: colour.textSub, marginTop: 6, marginHorizontal: 2, marginBottom: -2 }}>
      {text}
    </Text>
  );
}

function Tile({ item, onPress }: { item: Item; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${item.sub}${item.amount > 0 ? `. ${rand(item.amount)}` : ""}`}
      style={{
        flexDirection: "row", alignItems: "center", gap: 13,
        backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight,
        borderRadius: radius.lg + 2, paddingVertical: 12, paddingLeft: 12, paddingRight: 14,
      }}
    >
      <View style={{ width: 46, height: 46, borderRadius: 13, backgroundColor: item.tileBg, alignItems: "center", justifyContent: "center" }}>
        <BrandIcon name={item.icon} size={24} color={item.iconColour} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text, letterSpacing: -0.3 }}>{item.title}</Text>
        <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{item.sub}</Text>
      </View>
      {item.amount > 0 ? (
        <Text style={{ fontSize: 19, fontWeight: "800", color: colour.text, letterSpacing: -0.5 }}>{rand(item.amount)}</Text>
      ) : (
        <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>{item.action}</Text>
      )}
      <IconSymbol name="chevron.right" size={16} color={colour.textSub} />
    </TouchableOpacity>
  );
}
