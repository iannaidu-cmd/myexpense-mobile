// Phase 2, brief phase 6 (F2): the turnover tax check for someone who works
// for themselves. Questions over three steps, then a result that compares
// turnover tax with normal income tax on the person's own records for the
// tax year (lib/turnoverPersonal.ts). "I am registered for turnover tax"
// saves the date on the profile, which switches the app to turnover tax (F3).
// Companies use app/turnover-tax-check.tsx instead.
import { SourceLine, StepBars, YesNoQuestion } from "@/components/CompanyUi";
import { Card, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet } from "@/components/TeamUi";
import {
  TURNOVER_ALLOWED_SHARES,
  TURNOVER_CHECK_CHECKED,
  TURNOVER_CHECK_SOURCE,
  TURNOVER_REGISTER_SOURCE,
  TURNOVER_REGISTER_URL,
  type CheckResult,
} from "@/lib/companyChecks";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import {
  TURNOVER_ASSET_DISPOSAL_LIMIT,
  TURNOVER_PROFESSIONAL_SHARE,
  TURNOVER_TAX_LIMIT,
  TURNOVER_TAX_RATES_YEAR,
} from "@/lib/taxRules";
import {
  EMPTY_PERSONAL_TURNOVER_ANSWERS,
  PROFESSIONAL_SERVICES_COMMON,
  PROFESSIONAL_SERVICES_OTHER,
  listInWords,
  personalTurnoverResult,
  salesSummary,
  turnoverComparison,
  type PersonalTurnoverAnswers,
  type SalesSummary,
  type TurnoverComparison,
} from "@/lib/turnoverPersonal";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Stage = 0 | 1 | 2 | "result" | "register";

const millions = (n: number) => `R${n / 1_000_000} million`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export default function TurnoverCheckScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const activeTaxYear = useExpenseStore((s) => s.activeTaxYear);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<Partial<PersonalTurnoverAnswers>>({});
  const [registeredOn, setRegisteredOn] = useState<string | null>(null);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  // undefined = still loading; null = no tax details saved yet.
  const [cmp, setCmp] = useState<TurnoverComparison | null | undefined>(undefined);

  const [stage, setStage] = useState<Stage>(0);
  const [edits, setEdits] = useState<Partial<PersonalTurnoverAnswers>>({});
  const a: PersonalTurnoverAnswers = { ...EMPTY_PERSONAL_TURNOVER_ANSWERS, ...saved, ...edits };
  const set = (k: keyof PersonalTurnoverAnswers) => (v: boolean) => setEdits((e) => ({ ...e, [k]: v }));
  const [sharesSheet, setSharesSheet] = useState(false);
  const [proSheet, setProSheet] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let live = true;
      setFailed(false);
      Promise.all([profileService.getProfile(user.id), incomeService.getIncome(user.id, activeTaxYear)])
        .then(async ([profile, rows]) => {
          if (!live) return;
          const s = salesSummary(rows);
          setSaved((profile?.turnover_tax_answers as Partial<PersonalTurnoverAnswers> | null) ?? {});
          setRegisteredOn(profile?.turnover_tax_registered_on ?? null);
          setSummary(s);
          const est = await taxLiabilityService.refreshEstimate(user.id, activeTaxYear).catch(() => null);
          if (!live) return;
          setCmp(est ? turnoverComparison(est.input, s.sales, est.deductions) : null);
        })
        .catch(() => { if (live) setFailed(true); })
        .finally(() => { if (live) setLoading(false); });
      return () => { live = false; };
    }, [user, activeTaxYear]),
  );

  const back = () => {
    if (stage === "register") setStage(registeredOn ? 0 : "result");
    else if (stage === "result") setStage(2);
    else if (stage === 0) safeBack(router);
    else setStage((stage - 1) as Stage);
  };

  const shell = (body: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Simple tax on sales" subtitle="Turnover tax" showBack onBack={back} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>{body}</ScrollView>
    </SafeAreaView>
  );
  const heading = (t: string) => (
    <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.lg }}>{t}</Text>
  );
  const para = (t: string) => (
    <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20, marginBottom: space.md }}>{t}</Text>
  );

  if (loading) return shell(<ActivityIndicator color={colour.primary} style={{ marginTop: 40 }} />);
  if (failed || !summary)
    return shell(
      <Card>
        <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Couldn&apos;t load your figures</Text>
        <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>Please check your internet connection and try again.</Text>
      </Card>,
    );

  const saveRegistered = async (on: string | null) => {
    if (!user) return;
    setSaving(true);
    try {
      await profileService.updateProfile(user.id, { turnover_tax_registered_on: on });
      setRegisteredOn(on);
      showNotice({
        title: on
          ? "Saved. Your tax estimate now uses turnover tax."
          : "Saved. Your tax estimate now uses normal income tax.",
      });
      if (on) router.replace("/(tabs)" as any);
      else setStage(0);
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const registerSteps = (
    <>
      <Card>
        {[
          "Register on the SARS Online Query System (SOQS) or with a TT01 form.",
          "An existing business registers before the new tax year starts (1 March).",
          "A new business has two months from the day it started.",
        ].map((s, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 12, paddingVertical: 8 }}>
            <Text style={{ fontSize: 15, fontWeight: "800", color: colour.primary, width: 16 }}>{i + 1}</Text>
            <Text style={{ flex: 1, fontSize: 14.5, color: colour.text, lineHeight: 21 }}>{s}</Text>
          </View>
        ))}
        <SourceLine source={TURNOVER_REGISTER_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
      </Card>
      <PrimaryButton label="Open the SARS page" onPress={() => Linking.openURL(TURNOVER_REGISTER_URL)} />
    </>
  );

  // F2-7: already registered.
  if (registeredOn && stage !== "register") {
    return shell(
      <>
        <Card>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub }}>Registered on {shortDate(registeredOn)}</Text>
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
            I am registered for turnover tax
          </Text>
          <Row label={`Your sales in ${activeTaxYear}`} value={rand(summary.sales)} strong />
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
            The limit is {millions(TURNOVER_TAX_LIMIT)} a year.
          </Text>
        </Card>
        {para(
          `If your sales go over ${millions(TURNOVER_TAX_LIMIT)}, you must leave turnover tax and register for VAT. SARS removes you from the start of the month after you stop qualifying.`,
        )}
        {registerSteps}
        <SecondaryButton
          label={saving ? "Saving..." : "I am no longer on turnover tax"}
          onPress={() => !saving && saveRegistered(null)}
        />
      </>,
    );
  }

  // F2-1: nothing to compare yet.
  if (summary.sales <= 0 && stage !== "register") {
    return shell(
      <Card>
        <Text style={{ fontSize: 18, fontWeight: "800", color: colour.text }}>Add your income to compare</Text>
        <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, lineHeight: 20 }}>
          We compare turnover tax with normal income tax using your own income and expenses for this tax year.
        </Text>
        <View style={{ marginTop: space.md }}>
          <PrimaryButton label="Add income" onPress={() => router.push("/add-income" as any)} />
        </View>
      </Card>,
    );
  }

  if (stage === "register") {
    return shell(
      <>
        {heading("How to register")}
        {registerSteps}
        <SecondaryButton
          label={saving ? "Saving..." : "I am registered for turnover tax"}
          onPress={() => !saving && saveRegistered(localISODate(new Date()))}
        />
      </>,
    );
  }

  const seeResult = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await profileService.updateProfile(user.id, { turnover_tax_answers: { ...a } });
      setSaved(a);
      setEdits({});
      setResult(personalTurnoverResult(a, summary.sales));
      setStage("result");
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  if (stage === "result" && result && result.status !== "not_answered") {
    if (result.status === "does_not_qualify") {
      return shell(
        <>
          <Card>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub }}>Does not qualify</Text>
            <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
              Turnover tax is not open to you
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>{result.reason}</Text>
            <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
          </Card>
          <PrimaryButton label="Done" onPress={() => safeBack(router)} />
          <SecondaryButton label="Change my answers" onPress={() => setStage(0)} />
        </>,
      );
    }
    const ratesKnown = activeTaxYear === TURNOVER_TAX_RATES_YEAR;
    const tt = cmp?.withTurnover ?? null;
    const normal = cmp?.withNormal ?? null;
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
      <>
        <Card>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colour.statusGood }}>May qualify</Text>
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
            Turnover tax may suit you
          </Text>
          {!ratesKnown ? (
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 12, lineHeight: 20 }}>
              {`MyExpense has the turnover tax rates for ${TURNOVER_TAX_RATES_YEAR} only, so there is no comparison for ${activeTaxYear}.`}
            </Text>
          ) : cmp === null ? (
            <>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 12, lineHeight: 20 }}>
                To compare, add your tax details first. We use them to work out your normal income tax.
              </Text>
              <View style={{ marginTop: space.md }}>
                <PrimaryButton label="Add my tax details" onPress={() => router.push("/tax-liability-inputs" as any)} />
              </View>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 12 }}>
                {`From your sales of ${rand(summary.sales)} and expenses of ${rand(cmp?.businessExpenses ?? 0)} this tax year:`}
              </Text>
              {line("On turnover tax", tt, ttLower)}
              {line("On normal income tax", normal, normalLower, true)}
              {tt != null && normal != null && (
                <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text, marginTop: 6 }}>
                  Difference this tax year: {rand(Math.abs(normal - tt))}
                </Text>
              )}
              {cmp && cmp.otherIncomeTax > 0 && (
                <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 6, lineHeight: 18 }}>
                  {`"On turnover tax" includes ${rand(cmp.otherIncomeTax)} normal income tax on your other income, like a salary or interest.`}
                </Text>
              )}
            </>
          )}
        </Card>
        {para(
          "Turnover tax is worked out on your sales, not your profit, so expenses do not lower it. You can stay registered for VAT. If you pay staff, you still pay PAYE, UIF and SDL.",
        )}
        {para("Interest, rent and other investment income are still taxed the normal way, outside turnover tax.")}
        <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
        <PrimaryButton label="How to register" onPress={() => setStage("register")} />
        <SecondaryButton
          label={saving ? "Saving..." : "I am registered for turnover tax"}
          onPress={() => !saving && saveRegistered(localISODate(new Date()))}
        />
      </>,
    );
  }

  const share = summary.professionalShare;
  const proHint =
    share != null && summary.professional > 0
      ? `From your income: ${Math.round(share * 100)}% is marked as professional services. Is this right?`
      : "You can mark a payment as professional services when you add income.";
  const step = typeof stage === "number" ? stage : 2;
  return shell(
    <>
      <StepBars count={3} at={step} />
      {step === 0 && (
        <>
          {heading("Could turnover tax suit you?")}
          <YesNoQuestion
            title={`Are your yearly sales ${millions(TURNOVER_TAX_LIMIT)} or less?`}
            sub="Money in, before expenses. Not your salary or interest."
            value={a.sales_under_limit}
            onChange={set("sales_under_limit")}
          />
          <YesNoQuestion
            title={`Does more than ${Math.round(TURNOVER_PROFESSIONAL_SHARE * 100)}% of your income come from professional services?`}
            sub={proHint}
            value={a.professional_over_20}
            onChange={set("professional_over_20")}
          />
          <Text
            onPress={() => setProSheet(true)}
            style={{ fontSize: 14, fontWeight: "600", color: colour.primary, marginBottom: space.lg }}
          >
            What counts as professional services?
          </Text>
          <PrimaryButton label="Next" onPress={() => setStage(1)} disabled={a.sales_under_limit == null || a.professional_over_20 == null} />
        </>
      )}
      {step === 1 && (
        <>
          {heading("A few more questions")}
          <YesNoQuestion
            title="Do you own shares in a company that is not listed on the stock exchange?"
            sub="Some shares are allowed, like listed shares and unit trusts. Tap to see which."
            onSubPress={() => setSharesSheet(true)}
            value={a.unlisted_shares}
            onChange={set("unlisted_shares")}
          />
          <YesNoQuestion
            title="Are you a labour broker without an exemption certificate?"
            value={a.labour_broker_no_certificate}
            onChange={set("labour_broker_no_certificate")}
          />
          <YesNoQuestion
            title="Were you on turnover tax before and then left it?"
            value={a.registered_before}
            onChange={set("registered_before")}
          />
          <PrimaryButton
            label="Next"
            onPress={() => setStage(2)}
            disabled={a.unlisted_shares == null || a.labour_broker_no_certificate == null || a.registered_before == null}
          />
        </>
      )}
      {step === 2 && (
        <>
          {heading("Last questions")}
          <YesNoQuestion
            title="Are you in a partnership?"
            sub="If yes, we ask if all partners are people and if you are in only one partnership."
            value={a.in_partnership}
            onChange={set("in_partnership")}
          />
          {a.in_partnership === true && (
            <>
              <YesNoQuestion
                title="Is every partner a person, not a company or trust?"
                value={a.partners_all_people}
                onChange={set("partners_all_people")}
              />
              <YesNoQuestion
                title="Is this the only partnership you are in?"
                value={a.only_partnership}
                onChange={set("only_partnership")}
              />
            </>
          )}
          <YesNoQuestion
            title={`Have you sold business assets for more than ${millions(TURNOVER_ASSET_DISPOSAL_LIMIT)} over this year and the two before it?`}
            sub="Not counting equipment and other movable things you used in the business."
            value={a.assets_sold_over_limit}
            onChange={set("assets_sold_over_limit")}
          />
          <PrimaryButton
            label={saving ? "Saving..." : "See my result"}
            onPress={seeResult}
            disabled={
              saving ||
              a.in_partnership == null ||
              a.assets_sold_over_limit == null ||
              (a.in_partnership === true && (a.partners_all_people == null || a.only_partnership == null))
            }
          />
        </>
      )}
      <Sheet visible={sharesSheet} title="Shares you may own" sub="Owning these does not stop you using turnover tax." onClose={() => setSharesSheet(false)}>
        {TURNOVER_ALLOWED_SHARES.map((s) => (
          <Text key={s} style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, paddingVertical: 6 }}>
            {s}
          </Text>
        ))}
        <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
      </Sheet>
      <Sheet visible={proSheet} title="Professional services" sub="SARS counts income from these fields." onClose={() => setProSheet(false)}>
        <Text style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, paddingVertical: 6 }}>
          {`Freelancers most often meet: ${listInWords(PROFESSIONAL_SERVICES_COMMON)}.`}
        </Text>
        <Text style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, paddingVertical: 6 }}>
          {`SARS also counts: ${listInWords(PROFESSIONAL_SERVICES_OTHER)}.`}
        </Text>
        <SourceLine source={TURNOVER_CHECK_SOURCE} checked={TURNOVER_CHECK_CHECKED} />
        <View style={{ marginTop: space.md }}>
          <PrimaryButton label="Got it" onPress={() => setProSheet(false)} />
        </View>
      </Sheet>
    </>,
  );
}
