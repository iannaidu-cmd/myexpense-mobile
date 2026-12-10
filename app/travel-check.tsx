// Phase 2, B1/B2: Can you claim travel? Three questions, one per screen, then
// a plain result and the next step. Answers are saved to the profile for the
// active tax year (lib/travelCheck.ts) and decide whether the employee's
// second tab is Track or Deductions. A travel allowance captured on this
// year's IRP5 answers question 1, marked "From your IRP5".
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { safeBack } from "@/lib/navigation";
import {
  allowanceTypeForCode,
  travelResult,
  type TravelAllowanceType,
  type TravelResult,
} from "@/lib/travelCheck";
import { useExpenseStore } from "@/stores/expenseStore";
import { useIRP5Store } from "@/stores/irp5Store";
import { useTravelCheckStore } from "@/stores/travelCheckStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Option<T> = { value: T; title: string; sub?: string };

const ALLOWANCE_OPTIONS: Option<TravelAllowanceType>[] = [
  { value: "fixed", title: "Yes, a fixed amount each month", sub: "Code 3701 on your IRP5" },
  { value: "reimbursive", title: "Yes, paid per kilometre, and taxed", sub: "Code 3702 on your IRP5" },
  { value: "km_only", title: "My employer only pays back my kilometres, with no tax", sub: "Code 3703 on your IRP5" },
  { value: "none", title: "No", sub: "My employer pays nothing for travel" },
];

const YES_NO: Option<boolean>[] = [
  { value: true, title: "Yes" },
  { value: false, title: "No" },
];

const RESULT_COPY: Record<TravelResult, { tag: string; title: string; body: string }> = {
  claim: {
    tag: "May qualify",
    title: "You may be able to claim travel",
    body: "Your employer pays you a travel allowance. Keep a logbook of every work trip, and you may claim part of your car costs against it.",
  },
  km_only: {
    tag: "No travel claim",
    title: "Nothing more to claim",
    body: "Your employer already pays your kilometres back without tax, so there is nothing more to claim.",
  },
  none: {
    tag: "No travel claim",
    title: "No travel claim",
    body: "Driving between home and your usual workplace counts as private. To claim travel, your employer must pay you a travel allowance.",
  },
  company_car: {
    tag: "Company car",
    title: "Company car: you may pay less tax",
    body: "If you pay the full cost of fuel or maintenance yourself, the taxable value of the car can be lowered. A logbook shows your work and private kilometres.",
  },
};

// The commission line on the result, when commission is the reason.
const COMMISSION_BODY =
  "More than half of your pay is commission. Keep a logbook of every work trip, and you may claim part of your car costs against your commission.";

function OptionRow<T>({ option, selected, onPress }: { option: Option<T>; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{
        flexDirection: "row", alignItems: "center", gap: 12,
        backgroundColor: colour.white, borderRadius: radius.md,
        borderWidth: 1.5, borderColor: selected ? colour.primary : colour.borderLight,
        paddingVertical: 14, paddingHorizontal: 16, marginBottom: 10,
      }}
    >
      <View style={{
        width: 22, height: 22, borderRadius: 11, borderWidth: 2,
        borderColor: selected ? colour.primary : colour.border,
        alignItems: "center", justifyContent: "center",
      }}>
        {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colour.primary }} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{option.title}</Text>
        {option.sub && <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{option.sub}</Text>}
      </View>
    </TouchableOpacity>
  );
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      style={{
        height: 52, borderRadius: radius.pill,
        backgroundColor: disabled ? colour.border : colour.primary,
        alignItems: "center", justifyContent: "center", marginTop: space.md,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: "600", color: colour.white }}>{label}</Text>
    </TouchableOpacity>
  );
}

function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={{
        height: 52, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colour.border,
        backgroundColor: colour.white, alignItems: "center", justifyContent: "center", marginTop: 10,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function TravelCheckScreen() {
  const router = useRouter();
  const { activeTaxYear } = useExpenseStore();
  const { entries, load: loadIRP5 } = useIRP5Store();
  const { answers, load, save } = useTravelCheckStore();

  useEffect(() => { loadIRP5(); load(); }, [loadIRP5, load]);

  // Question 1 from this year's IRP5, when one has a travel allowance code.
  const fromIRP5 = useMemo(() => {
    for (const e of entries) {
      if (e.taxYear !== activeTaxYear) continue;
      const t = allowanceTypeForCode(e.travelAllowanceCode);
      if (t) return t;
    }
    return null;
  }, [entries, activeTaxYear]);

  const [step, setStep] = useState(0);
  // What was tapped on this visit; until then, start from the IRP5, else the
  // last answers.
  const [pickedAllowance, setAllowance] = useState<TravelAllowanceType | null>(null);
  const [pickedCommission, setCommission] = useState<boolean | null>(null);
  const [pickedCompanyCar, setCompanyCar] = useState<boolean | null>(null);
  const allowance = pickedAllowance ?? fromIRP5 ?? answers?.allowance ?? null;
  const commission = pickedCommission ?? answers?.commissionOverHalf ?? null;
  const companyCar = pickedCompanyCar ?? answers?.hasCompanyCar ?? null;
  const [result, setResult] = useState<TravelResult | null>(null);
  const [saving, setSaving] = useState(false);


  const finish = async () => {
    if (allowance == null || commission == null || companyCar == null) return;
    setSaving(true);
    try {
      await save({ allowance, commissionOverHalf: commission, hasCompanyCar: companyCar, taxYear: activeTaxYear });
      setResult(travelResult({ allowance, commissionOverHalf: commission, hasCompanyCar: companyCar }));
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const goBack = () => {
    if (result) { setResult(null); return; }
    if (step > 0) { setStep(step - 1); return; }
    safeBack(router);
  };

  if (result) {
    const copy = RESULT_COPY[result];
    const commissionReason = result === "claim" && allowance !== "fixed" && allowance !== "reimbursive";
    const positive = result === "claim" || result === "company_car";
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Your result" subtitle={activeTaxYear} showBack onBack={goBack} />
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.lg,
            borderWidth: 1, borderColor: colour.borderLight, padding: 20,
          }}>
            <View style={{
              alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4,
              backgroundColor: positive ? colour.brandTeal : colour.surface1,
            }}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: colour.noir }}>{copy.tag}</Text>
            </View>
            <Text style={{ fontSize: 22, fontWeight: "800", color: colour.text, marginTop: 12, letterSpacing: -0.4 }}>
              {copy.title}
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
              {commissionReason ? COMMISSION_BODY : copy.body}
            </Text>
          </View>

          {(result === "claim" || result === "company_car") && (
            <PrimaryButton label="Set up my logbook" onPress={() => router.replace("/mileage-tracker" as any)} />
          )}
          {result === "km_only" && (
            <>
              <PrimaryButton label="Keep a trip log for my employer" onPress={() => router.replace("/mileage-tracker" as any)} />
              <SecondaryButton label="See what you can claim" onPress={() => router.replace("/tax-liability-inputs" as any)} />
            </>
          )}
          {result === "none" && (
            <PrimaryButton label="See what you can claim" onPress={() => router.replace("/tax-liability-inputs" as any)} />
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const questions = [
    {
      title: "Does your employer pay you a travel allowance?",
      sub: "Look on your IRP5 for code 3701 or 3702.",
      body: ALLOWANCE_OPTIONS.map((o) => (
        <OptionRow key={o.value} option={o} selected={allowance === o.value} onPress={() => setAllowance(o.value)} />
      )),
      ready: allowance != null,
    },
    {
      title: "Is more than half of your pay commission?",
      sub: "Commission is pay based on what you sell.",
      body: YES_NO.map((o) => (
        <OptionRow key={String(o.value)} option={o} selected={commission === o.value} onPress={() => setCommission(o.value)} />
      )),
      ready: commission != null,
    },
    {
      title: "Do you have a company car?",
      sub: "A car your employer owns that you can use.",
      body: YES_NO.map((o) => (
        <OptionRow key={String(o.value)} option={o} selected={companyCar === o.value} onPress={() => setCompanyCar(o.value)} />
      )),
      ready: companyCar != null,
    },
  ];
  const q = questions[step];
  const last = step === questions.length - 1;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Can you claim travel?" subtitle={activeTaxYear} showBack onBack={goBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <View style={{ flexDirection: "row", gap: 6, marginBottom: space.lg }}>
          {questions.map((_, i) => (
            <View key={i} style={{
              flex: 1, height: 4, borderRadius: 2,
              backgroundColor: i <= step ? colour.primary : colour.borderLight,
            }} />
          ))}
        </View>
        <Text style={{ fontSize: 12, fontWeight: "600", color: colour.textSub }}>
          Question {step + 1} of {questions.length}
        </Text>
        <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 6, letterSpacing: -0.3 }}>
          {q.title}
        </Text>
        <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, marginBottom: space.lg, lineHeight: 20 }}>
          {q.sub}
        </Text>
        {step === 0 && fromIRP5 && allowance === fromIRP5 && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 }}>
            <IconSymbol name="doc.text.fill" size={14} color={colour.textSub} />
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: colour.textSub }}>From your IRP5</Text>
          </View>
        )}
        {q.body}
        <PrimaryButton
          label={last ? (saving ? "Saving…" : "See my result") : "Next"}
          disabled={!q.ready || saving}
          onPress={() => (last ? finish() : setStep(step + 1))}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
