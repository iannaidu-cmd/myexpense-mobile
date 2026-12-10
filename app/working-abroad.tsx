// Phase 2, B7b: Working abroad. Asks whether the employee worked outside South
// Africa this tax year, then the days abroad in any 12 months, the longest
// unbroken stretch and the employment income for those days, and shows what
// may be tax-free (lib/workingAbroad.ts, s10(1)(o)(ii)) or the test not met.
// Saved to the year's estimate; the exempt part comes off taxable income in
// the Home estimate.
import { Card, NumberField, OptionRow, PrimaryButton, rand, SecondaryButton, YES_NO } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { safeBack } from "@/lib/navigation";
import {
  FOREIGN_EMPLOYMENT_EXEMPTION_CAP,
  FOREIGN_EMPLOYMENT_MIN_DAYS,
  FOREIGN_EMPLOYMENT_MIN_STRETCH,
} from "@/lib/taxRules";
import { foreignEmploymentExemption, type AbroadResult } from "@/lib/workingAbroad";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Step = "question" | "details" | "result";

const capLabel = `R${(FOREIGN_EMPLOYMENT_EXEMPTION_CAP / 1_000_000).toLocaleString("en-ZA")} million`;

function Test({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 10 }}>
      <View style={{
        width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center",
        backgroundColor: ok ? colour.brandTeal : colour.white, borderWidth: ok ? 0 : 2, borderColor: colour.border,
      }}>
        {ok && <IconSymbol name="checkmark" size={13} color={colour.noir} />}
      </View>
      <Text style={{ flex: 1, fontSize: 14.5, color: colour.text }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

export default function WorkingAbroadScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { activeTaxYear } = useExpenseStore();
  const [step, setStep] = useState<Step>("question");
  const [worked, setWorked] = useState<boolean | null>(null);
  const [days, setDays] = useState("");
  const [stretch, setStretch] = useState("");
  const [income, setIncome] = useState("");
  const [result, setResult] = useState<AbroadResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    taxLiabilityService
      .getEstimate(user.id, activeTaxYear)
      .then((e) => {
        if (e?.days_abroad == null) return;
        setWorked(e.days_abroad > 0);
        setDays(String(e.days_abroad));
        setStretch(String(e.longest_stretch_abroad ?? ""));
        setIncome(e.foreign_employment_income != null ? String(Number(e.foreign_employment_income)) : "");
      })
      .catch(() => {});
  }, [user, activeTaxYear]);

  const daysN = parseInt(days, 10);
  const stretchN = parseInt(stretch, 10);
  const incomeN = parseFloat(income);
  const detailsValid =
    Number.isFinite(daysN) && daysN >= 0 && daysN <= 366 &&
    Number.isFinite(stretchN) && stretchN >= 0 && stretchN <= daysN &&
    Number.isFinite(incomeN) && incomeN >= 0 && incomeN <= 9999999.99;

  const save = async (patch: { days_abroad: number; longest_stretch_abroad: number; foreign_employment_income: number }) => {
    if (!user) return false;
    setSaving(true);
    try {
      await taxLiabilityService.saveDeductionInputs(user.id, activeTaxYear, patch);
      return true;
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const next = async () => {
    if (worked === false) {
      // Saved as 0 days so the Deductions list shows it was answered.
      if (await save({ days_abroad: 0, longest_stretch_abroad: 0, foreign_employment_income: 0 })) safeBack(router);
      return;
    }
    setStep("details");
  };

  const seeResult = async () => {
    if (!detailsValid) return;
    const patch = { days_abroad: daysN, longest_stretch_abroad: stretchN, foreign_employment_income: Math.round(incomeN * 100) / 100 };
    if (await save(patch)) {
      setResult(foreignEmploymentExemption({ daysAbroad: daysN, longestStretch: stretchN, foreignIncome: incomeN }));
      setStep("result");
    }
  };

  const back = () => {
    if (step === "result") setStep("details");
    else if (step === "details") setStep("question");
    else safeBack(router);
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Working abroad" subtitle={activeTaxYear} showBack onBack={back} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
          {step === "question" && (
            <>
              <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3 }}>
                Did you work outside South Africa this tax year?
              </Text>
              <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, marginBottom: space.lg }}>
                For a foreign or a local employer.
              </Text>
              {YES_NO.map((o) => (
                <OptionRow key={String(o.value)} option={o} selected={worked === o.value} onPress={() => setWorked(o.value)} />
              ))}
              <PrimaryButton label={saving ? "Saving…" : "Next"} disabled={worked == null || saving} onPress={next} />
            </>
          )}

          {step === "details" && (
            <>
              <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.lg }}>
                Your time abroad
              </Text>
              <NumberField label="Days outside South Africa in any 12 months" value={days} onChange={setDays} />
              <NumberField label="Longest unbroken stretch, in days" value={stretch} onChange={setStretch} />
              <NumberField
                label="Employment income earned for those days"
                hint="From your payslips or IRP5 for that period. This is only for a salary from a job. Money from your own business abroad does not count."
                value={income}
                onChange={setIncome}
                prefix="R"
              />
              {days !== "" && stretch !== "" && Number.isFinite(stretchN) && Number.isFinite(daysN) && stretchN > daysN && (
                <Text style={{ fontSize: 13, color: colour.danger, marginBottom: space.sm }}>
                  The longest stretch can&apos;t be more than the total days.
                </Text>
              )}
              <PrimaryButton label={saving ? "Saving…" : "See my result"} disabled={!detailsValid || saving} onPress={seeResult} />
            </>
          )}

          {step === "result" && result && (
            <>
              <Card style={{ padding: 20 }}>
                <View style={{
                  alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4,
                  backgroundColor: result.qualifies ? colour.brandTeal : colour.surface1,
                }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: colour.noir }}>
                    {result.qualifies ? "May qualify" : "Does not qualify"}
                  </Text>
                </View>
                {result.qualifies ? (
                  <>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: colour.textSub, marginTop: 12 }}>
                      Income that may be tax-free
                    </Text>
                    <Text style={{ fontSize: 36, fontWeight: "800", color: colour.text, letterSpacing: -1.2, marginTop: 2 }}>
                      {rand(result.exempt)}
                    </Text>
                    <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
                      {`Estimate. Up to ${capLabel} of employment income earned abroad can be tax-free.`}
                      {result.overCap > 0 ? ` The other ${rand(result.overCap)} is still taxed.` : ""}
                    </Text>
                  </>
                ) : (
                  <Text style={{ fontSize: 15, color: colour.textSub, marginTop: 12, lineHeight: 21 }}>
                    {!result.daysOk
                      ? `To be tax-free you need more than ${FOREIGN_EMPLOYMENT_MIN_DAYS} full days outside South Africa in a 12-month period.`
                      : `To be tax-free you need a stretch of more than ${FOREIGN_EMPLOYMENT_MIN_STRETCH} full days in a row outside South Africa.`}
                  </Text>
                )}
              </Card>
              <Card>
                <Test
                  label={`More than ${FOREIGN_EMPLOYMENT_MIN_DAYS} full days outside South Africa`}
                  ok={result.daysOk}
                  value={result.daysOk ? `Yes, ${daysN}` : `No, ${daysN}`}
                />
                <Test
                  label={`More than ${FOREIGN_EMPLOYMENT_MIN_STRETCH} unbroken full days`}
                  ok={result.stretchOk}
                  value={result.stretchOk ? `Yes, ${stretchN}` : `No, ${stretchN}`}
                />
                <Text style={{ fontSize: 12, color: colour.textSub, marginTop: 6 }}>
                  Source: SARS foreign employment income guide · Checked on 10 Dec 2026
                </Text>
              </Card>
              {result.qualifies ? (
                <PrimaryButton label="Done" onPress={() => safeBack(router)} />
              ) : (
                <>
                  <PrimaryButton label="Change my answers" onPress={() => setStep("details")} />
                  <SecondaryButton label="Done" onPress={() => safeBack(router)} />
                </>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <MXTabBar />
    </SafeAreaView>
  );
}
