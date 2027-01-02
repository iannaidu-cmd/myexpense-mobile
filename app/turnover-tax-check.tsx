// Phase 2, C4: Turnover tax check. Companies only. Six questions over three
// steps (the tax year is read from company details), then a result. When the
// company may qualify, the result compares turnover tax with tax at the
// company's normal rates from this year's records, and "How to register"
// leads to "I have registered", which switches the Home estimate to turnover
// tax (lib/companyFigures.ts). The answers are kept on the company.
import { SourceLine, StepBars, YesNoQuestion } from "@/components/CompanyUi";
import { Card, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet } from "@/components/TeamUi";
import {
  EMPTY_TURNOVER_ANSWERS,
  TURNOVER_ALLOWED_SHARES,
  TURNOVER_CHECK_CHECKED,
  TURNOVER_CHECK_SOURCE,
  TURNOVER_REGISTER_URL,
  turnoverResult,
  type CheckResult,
  type TurnoverAnswers,
} from "@/lib/companyChecks";
import { companyTaxFor } from "@/lib/companyFigures";
import { turnoverTaxEstimate } from "@/lib/companyTax";
import { MONTH_NAMES, companyYearForLabel } from "@/lib/companyYear";
import { safeBack } from "@/lib/navigation";
import { SOQS_TURNOVER_URL, TURNOVER_HOW_TO_REGISTER_SOURCE, TURNOVER_REGISTER_CHECKED } from "@/lib/turnoverRegister";
import { localISODate } from "@/lib/dateInput";
import { assetService } from "@/services/assetService";
import { capitalGainService } from "@/services/capitalGainService";
import { companyDisposalYear, turnoverSalesThreeYears } from "@/lib/capitalGains";
import { TAXATION_LAWS_2026_IN_FORCE } from "@/lib/taxRules";
import { companyTaxService } from "@/services/companyTaxService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useCompanyStore } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Linking, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Stage = 0 | 1 | 2 | "result" | "register";

export default function TurnoverTaxCheckScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const update = useCompanyStore((s) => s.update);
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);

  const [stage, setStage] = useState<Stage>(0);
  const [edits, setEdits] = useState<Partial<TurnoverAnswers>>({});
  const a: TurnoverAnswers = { ...EMPTY_TURNOVER_ANSWERS, ...(company?.turnover_tax_answers ?? {}), ...edits };
  const set = (k: keyof TurnoverAnswers) => (v: boolean) => setEdits((e) => ({ ...e, [k]: v }));
  const [sharesSheet, setSharesSheet] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [fig, setFig] = useState<{ income: number; normalTax: number; sbc: boolean } | null>(null);
  // Business assets the company recorded as sold over three years.
  const [assetSales, setAssetSales] = useState(0);

  useEffect(() => {
    if (!userId || !company) return;
    const year = companyYearForLabel(company.year_end_month, taxYear);
    Promise.all([
      companyTaxService.yearTotals(userId, company, year),
      assetService.allowancesForYear(company, year).catch(() => 0),
    ])
      .then(([totals, allowances]) => {
        const ct = companyTaxFor(totals, { ...company, turnover_tax_registered: false }, allowances, year.endIso);
        setFig({ income: totals.income, normalTax: ct.tax, sbc: ct.sbc.status === "may_qualify" });
      })
      .catch(() => {});
    capitalGainService
      .list(userId, company.id)
      .then((all) => setAssetSales(turnoverSalesThreeYears(all, true, taxYear, (d) => companyDisposalYear(company.year_end_month, d))))
      .catch(() => {});
  }, [userId, company, taxYear]);

  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Turnover tax check" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 14.5, color: colour.textSub }}>Open a company to use this check.</Text>
      </SafeAreaView>
    );
  }

  const feb = company.year_end_month === 2;

  const seeResult = async () => {
    setSaving(true);
    try {
      await update(company.id, { turnover_tax_answers: a });
      setResult(turnoverResult(a, company.year_end_month, fig?.income ?? 0, assetSales));
      setStage("result");
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const registered = async () => {
    setSaving(true);
    try {
      await update(company.id, { turnover_tax_registered: true, turnover_tax_since: localISODate(new Date()) });
      showNotice({ title: "Saved. Your tax estimate on Home now uses turnover tax." });
      router.replace("/(tabs)" as any);
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const back = () => {
    if (stage === "register") setStage("result");
    else if (stage === "result") setStage(2);
    else if (stage === 0) safeBack(router);
    else setStage((stage - 1) as Stage);
  };

  const shell = (title: string, body: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={title} showBack onBack={back} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>{body}</ScrollView>
    </SafeAreaView>
  );

  const heading = (t: string) => (
    <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.lg }}>{t}</Text>
  );

  if (stage === "register") {
    const steps = [
      "Register online on the SARS Online Query System (SOQS), or fill in a TT01 form.",
      "Email a signed TT01 to SARS at contactus@sars.gov.za, or take it to an appointment at a SARS branch.",
      TAXATION_LAWS_2026_IN_FORCE ? "Do it before the tax year ends." : "Do it before the new tax year starts.",
      "A new company has two months from when it started trading.",
    ];
    return shell(
      "How to register",
      <>
        <Card>
          {steps.map((s, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, paddingVertical: 8 }}>
              <Text style={{ fontSize: 15, fontWeight: "800", color: colour.primary, width: 16 }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 14.5, color: colour.text, lineHeight: 21 }}>{s}</Text>
            </View>
          ))}
        </Card>
        <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20 }}>
          If sales go over R2.3 million, the company must leave turnover tax and register for VAT.
        </Text>
        <SourceLine source={TURNOVER_HOW_TO_REGISTER_SOURCE} checked={TURNOVER_REGISTER_CHECKED} />
        <PrimaryButton label="Open SOQS" onPress={() => Linking.openURL(SOQS_TURNOVER_URL)} />
        <SecondaryButton label="Open the SARS page" onPress={() => Linking.openURL(TURNOVER_REGISTER_URL)} />
        <SecondaryButton label={saving ? "Saving..." : "I have registered"} onPress={() => !saving && registered()} />
      </>,
    );
  }

  if (stage === "result" && result && result.status !== "not_answered") {
    const yes = result.status === "may_qualify";
    if (!yes) {
      return shell(
        "Turnover tax check",
        <>
          <Card>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub }}>Does not qualify</Text>
            <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
              Turnover tax is not open to this company
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>{result.reason}</Text>
            <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
          </Card>
          <PrimaryButton label="Done" onPress={() => safeBack(router)} />
          <SecondaryButton label="Change my answers" onPress={() => setStage(0)} />
        </>,
      );
    }
    const tt = fig ? turnoverTaxEstimate(fig.income) : null;
    const normal = fig?.normalTax ?? null;
    const ttLower = tt != null && normal != null && tt < normal;
    const normalLower = tt != null && normal != null && normal < tt;
    const line = (label: string, amount: number | null, lower: boolean, last?: boolean) => (
      <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14.5, color: colour.text, fontWeight: "600" }}>{label}</Text>
          <Text style={{ fontSize: 12, color: colour.textSub, marginTop: 2 }}>Estimate{lower ? " · Lower" : ""}</Text>
        </View>
        <Text style={{ fontSize: 17, fontWeight: "800", color: lower ? colour.statusGood : colour.text }}>
          {amount == null ? "..." : rand(amount)}
        </Text>
      </View>
    );
    return shell(
      "Turnover tax check",
      <>
        <Card>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colour.statusGood }}>May qualify</Text>
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
            Turnover tax may suit the company
          </Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 12 }}>From this year&apos;s figures:</Text>
          {line("On turnover tax", tt, ttLower)}
          {line(fig?.sbc ? "At small company rates" : "At the company rate of 27%", normal, normalLower, true)}
          {tt != null && normal != null && (
            <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text, marginTop: 6 }}>
              Difference this year: {rand(Math.abs(normal - tt))}
            </Text>
          )}
        </Card>
        <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20 }}>
          Turnover tax is worked out on sales, not profit, so expenses do not lower it. The company can stay registered for VAT. If you pay staff, you still pay PAYE, UIF and SDL.
        </Text>
        <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
        <PrimaryButton label="How to register" onPress={() => setStage("register")} />
        <SecondaryButton label="Not now" onPress={() => safeBack(router)} />
      </>,
    );
  }

  const steps = typeof stage === "number" ? stage : 2;
  return shell(
    "Turnover tax check",
    <>
      <StepBars count={3} at={steps} />
      {steps === 0 && (
        <>
          {heading("Could turnover tax suit the company?")}
          <YesNoQuestion title="Are the company's sales R2.3 million or less a year?" sub="Money in, before expenses." value={a.sales_under_limit} onChange={set("sales_under_limit")} />
          <YesNoQuestion title="Is every shareholder a person, not a company or trust?" value={a.shareholders_all_people} onChange={set("shareholders_all_people")} />
          <YesNoQuestion
            title="Does the company own shares in a company that is not listed on the stock exchange?"
            sub="Some shares are allowed. Tap to see which."
            onSubPress={() => setSharesSheet(true)}
            value={a.holds_unlisted_shares}
            onChange={set("holds_unlisted_shares")}
          />
          <PrimaryButton
            label="Next"
            onPress={() => setStage(1)}
            disabled={a.sales_under_limit == null || a.shareholders_all_people == null || a.holds_unlisted_shares == null}
          />
        </>
      )}
      {steps === 1 && (
        <>
          {heading("About the company's income")}
          <YesNoQuestion
            title="Does more than 20% of income come from investments and professional services together?"
            sub="Investments are interest, rent, royalties and dividends."
            value={a.over_20pct_investment_professional}
            onChange={set("over_20pct_investment_professional")}
          />
          <YesNoQuestion
            title="Is the company a personal service provider?"
            sub="A company that mainly sells one person's services to a client, as if they were an employee."
            value={a.personal_service_provider}
            onChange={set("personal_service_provider")}
          />
          <PrimaryButton
            label="Next"
            onPress={() => setStage(2)}
            disabled={a.over_20pct_investment_professional == null || a.personal_service_provider == null}
          />
        </>
      )}
      {steps === 2 && (
        <>
          {heading("Last two questions")}
          {!TAXATION_LAWS_2026_IN_FORCE && <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, lineHeight: 21 }}>
              Does the company&apos;s tax year end on the last day of February?
            </Text>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text, marginTop: 10 }}>
              {feb ? "Yes, February" : `No, ${MONTH_NAMES[company.year_end_month - 1]}`}
            </Text>
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>From company details</Text>
          </Card>}
          <YesNoQuestion
            title="Is the company a public benefit organisation, recreational club or similar body?"
            value={a.pbo_or_club}
            onChange={set("pbo_or_club")}
          />
          <PrimaryButton label={saving ? "Saving..." : "See my result"} onPress={seeResult} disabled={saving || a.pbo_or_club == null} />
        </>
      )}
      <Sheet visible={sharesSheet} title="Shares the company may own" sub="Owning these does not stop the company using turnover tax." onClose={() => setSharesSheet(false)}>
        {TURNOVER_ALLOWED_SHARES.map((s) => (
          <Text key={s} style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, paddingVertical: 6 }}>
            {s}
          </Text>
        ))}
        <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
      </Sheet>
    </>,
  );
}
