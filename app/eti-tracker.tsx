// Phase 2, D7: Tax break for hiring young people (the employment tax
// incentive). The owner's list of employees, this month's estimate for each,
// and the EMP201 worksheet (L6). On the Growth plan; on Starter or no plan
// it shows what it is and the plan it needs. A sole proprietor with staff
// (stores/payrollEmployer.ts) uses it on MyExpense Pro.
import { SourceLine } from "@/components/CompanyUi";
import { Card, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { cardStyle, randCents } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { PLAN_INFO, isCompanyPlan, planIncludes, type CompanyPlan } from "@/lib/companyPlans";
import { ETI_CHECKED, ETI_SOURCE, etiForMonth, etiTotal } from "@/lib/eti";
import { safeBack } from "@/lib/navigation";
import { payrollFigures, ymIso } from "@/lib/payroll";
import { shareEmp201WorksheetPDF } from "@/services/emp201Service";
import { payrollService, type PayrollMonthRow } from "@/services/payrollService";
import { teamService, type EtiEmployeeRow } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { usePayrollEmployer } from "@/stores/payrollEmployer";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function EtiTrackerScreen() {
  const router = useRouter();
  const company = usePayrollEmployer();
  const person = company?.kind === "person";
  const isPremium = useAuthStore((s) => s.isPremium);
  const now = new Date();
  const [ym, setYm] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const [list, setList] = useState<EtiEmployeeRow[] | null>(null);
  const [plan, setPlan] = useState<CompanyPlan | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!company) return;
      let live = true;
      // A sole proprietor has no company plan: Pro decides instead.
      (person ? Promise.resolve(isPremium ? "growth" : null) : teamService.planOf(company.key as string))
        .then(async (p) => {
          if (!live) return;
          const pl = isCompanyPlan(p) ? p : null;
          setPlan(pl);
          if (planIncludes(pl, "growth")) {
            const l = await teamService.etiEmployees(company.key);
            if (live) setList(l);
          }
          setFailed(false);
        })
        .catch(() => live && setFailed(true));
      return () => { live = false; };
    }, [company, person, isPremium]),
  );

  const shift = (by: number) =>
    setYm(({ year, month }) => {
      const m = month + by;
      return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m };
    });

  const download = async () => {
    if (!company || !list) return;
    setDownloading(true);
    try {
      // The month's payroll (C16), if entered, fills in PAYE, SDL and UIF.
      const saved = (await payrollService.months(company.key).catch(() => [] as PayrollMonthRow[]))
        .find((m) => m.month === ymIso(ym)) ?? null;
      await shareEmp201WorksheetPDF({
        companyName: company.name,
        year: ym.year,
        month: ym.month,
        employees: list,
        payroll: saved ? payrollFigures(ym, saved.pay_lines, saved.paye_from_payroll ? saved.paye : null, saved.pay_line_parts) : null,
        etiBroughtForward: saved?.eti_brought_forward ?? 0,
        generatedOn: new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }),
      });
    } catch {
      showNotice({ title: "Couldn't make the worksheet", message: "Please try again." });
    } finally {
      setDownloading(false);
    }
  };

  const header = <MXHeader title="Young staff incentive" showBack onBack={() => safeBack(router)} />;

  if (!company || plan === undefined) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        {failed ? (
          <View style={{ padding: space.lg }}>
            <Card>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Couldn't load this</Text>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>Please check your internet connection and try again.</Text>
            </Card>
          </View>
        ) : (
          <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
        )}
      </SafeAreaView>
    );
  }

  const intro = (
    <>
      <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3 }}>Tax break for hiring young people</Text>
      <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, marginBottom: space.lg, lineHeight: 20 }}>
        Staff aged 18 to 29 may lower the PAYE {person ? "you pay" : "the company pays"}. SARS calls this the employment tax incentive (ETI).
      </Text>
    </>
  );

  if (!planIncludes(plan, "growth") && person) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        {header}
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          {intro}
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Young staff incentive</Text>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: 2 }}>On MyExpense Pro</Text>
            <Text style={{ fontSize: 14, color: colour.text, marginTop: 10, lineHeight: 20 }}>
              See which staff aged 18 to 29 may qualify for lower PAYE.
            </Text>
          </Card>
          <PrimaryButton label="See Pro" onPress={() => router.push("/paywall-upgrade?from=eti" as any)} />
          <SecondaryButton label="Not now" onPress={() => safeBack(router)} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!planIncludes(plan, "growth")) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        {header}
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          {intro}
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Young staff incentive</Text>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: 2 }}>On the Growth plan</Text>
            <Text style={{ fontSize: 14, color: colour.text, marginTop: 10, lineHeight: 20 }}>
              See which staff aged 18 to 29 may qualify for lower PAYE.
            </Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
              {plan ? `You are on ${PLAN_INFO[plan].name}. Move to Growth to use this.` : "Move to Growth to use this."}
            </Text>
          </Card>
          <PrimaryButton label="See plans" onPress={() => router.push({ pathname: "/company-plans", params: { plan: "growth" } } as any)} />
          <SecondaryButton label="Not now" onPress={() => safeBack(router)} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const people = list ?? [];
  const { total, qualifying } = etiTotal(people, ym.year, ym.month);
  const isThisMonth = ym.year === now.getFullYear() && ym.month === now.getMonth() + 1;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {intro}

        {list == null ? (
          <ActivityIndicator color={colour.primary} />
        ) : people.length === 0 ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Add an employee to check the incentive</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
              We check the SARS conditions for each person. We never suggest changes to pay or hiring.
            </Text>
            <PrimaryButton label="Add an employee" onPress={() => router.push("/eti-employee" as any)} />
          </Card>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: space.sm }}>
              <TouchableOpacity onPress={() => shift(-1)} hitSlop={10} accessibilityLabel="Month before">
                <IconSymbol name="chevron.left" size={18} color={colour.primary} />
              </TouchableOpacity>
              <Text style={{ flex: 1, textAlign: "center", fontSize: 15, fontWeight: "700", color: colour.text }}>
                {`${MONTH_NAMES[ym.month - 1]} ${ym.year}`}
              </Text>
              <TouchableOpacity onPress={() => shift(1)} hitSlop={10} accessibilityLabel="Month after">
                <IconSymbol name="chevron.right" size={18} color={colour.primary} />
              </TouchableOpacity>
            </View>

            <View style={{ backgroundColor: colour.noir, borderRadius: radius.lg, padding: 18, marginBottom: space.md }}>
              <Text style={{ fontSize: 13, color: colour.onNoir2, fontWeight: "600" }}>
                {`${isThisMonth ? "This month" : MONTH_NAMES[ym.month - 1]}, for ${qualifying} ${qualifying === 1 ? "person" : "people"} · Estimate`}
              </Text>
              <Text style={{ fontSize: 28, fontWeight: "800", color: colour.onNoir, marginTop: 4 }}>{randCents(total)}</Text>
              <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 4, lineHeight: 18 }}>
                Your payroll claims this on the EMP201, the monthly payroll form you send to SARS.
              </Text>
            </View>

            <View style={[cardStyle, { paddingHorizontal: 14, marginBottom: space.md }]}>
              {people.map((p, i) => {
                const r = etiForMonth(p, ym.year, ym.month);
                return (
                  <TouchableOpacity
                    key={p.id}
                    activeOpacity={0.8}
                    onPress={() => router.push({ pathname: "/eti-employee", params: { id: p.id, year: String(ym.year), month: String(ym.month) } } as any)}
                    style={{
                      flexDirection: "row", alignItems: "center", paddingVertical: 13,
                      borderBottomWidth: i === people.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }} numberOfLines={1}>{p.full_name}</Text>
                      <Text style={{ fontSize: 12.5, color: colour.textSub }} numberOfLines={1}>
                        {r.qualifies
                          ? `${r.period === "first" ? "First 12 months" : "Months 13 to 24"} · ${randCents(p.monthly_pay)} a month`
                          : r.reason}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end", marginRight: 8 }}>
                      {r.qualifies && <Text style={{ fontSize: 15, fontWeight: "800", color: colour.text }}>{randCents(r.amount)}</Text>}
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: r.qualifies ? colour.statusGood : colour.textSub }}>
                        {r.qualifies ? "May qualify" : "Does not qualify"}
                      </Text>
                    </View>
                    <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
                  </TouchableOpacity>
                );
              })}
            </View>

            <PrimaryButton
              label={downloading ? "Making the worksheet..." : "Download EMP201 worksheet"}
              onPress={download}
              disabled={downloading}
            />
            <SecondaryButton label="Add an employee" onPress={() => router.push("/eti-employee" as any)} />
            <SourceLine source={ETI_SOURCE} checked={ETI_CHECKED} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
