// Phase 2, C1: Set up your company. Four short steps; only the name is needed.
//   1. Name, registration number, income tax number
//   2. Financial year end, VAT number, how many people work for it
//   3. The three small business corporation questions (Skip for now)
//   4. The 30-day free trial, then the plans (C9)
// The company is saved at the end of step 3, so skipping the plans still
// leaves a company to work in. "Add another company" on the C2 switcher opens
// this screen again.
import { Choices, MonthField, StepBars, TextField, YesNoQuestion } from "@/components/CompanyUi";
import { PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { digitsOnly, formatCompanyRegNumber, isCompanyRegNumber, isCompanyTaxNumber, isVatNumber } from "@/lib/companyTax";
import { planForStaffBand } from "@/lib/companyPlans";
import { safeBack } from "@/lib/navigation";
import { TT03_PLAN_NOTE } from "@/lib/sarsDates";
import type { StaffBand } from "@/services/companyService";
import { useCompanyStore } from "@/stores/companyStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const STAFF_BANDS: { value: StaffBand; label: string }[] = [
  { value: "just_me", label: "Just me" },
  { value: "2_3", label: "2 to 3" },
  { value: "4_15", label: "4 to 15" },
  { value: "16_50", label: "16 to 50" },
];

const TRIAL_STEPS: { title: string; sub?: string }[] = [
  { title: "Add your income and expenses" },
  { title: "See your company tax as you go" },
  { title: "Get your ITR14 pack at year end", sub: TT03_PLAN_NOTE },
];

export default function CompanySetupScreen() {
  const router = useRouter();
  const create = useCompanyStore((s) => s.create);

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [regNumber, setRegNumber] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [yearEnd, setYearEnd] = useState(2);
  const [vatNumber, setVatNumber] = useState("");
  const [staffBand, setStaffBand] = useState<StaffBand | null>(null);
  const [allPeople, setAllPeople] = useState<boolean | null>(null);
  const [otherShares, setOtherShares] = useState<boolean | null>(null);
  const [over20, setOver20] = useState<boolean | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const [saving, setSaving] = useState(false);

  // Wrong formats only show once Next has been tapped, never while typing.
  const regError = showChecks && regNumber.trim() && !isCompanyRegNumber(regNumber)
    ? "This should look like 2024/123456/07." : null;
  const taxError = showChecks && taxNumber.trim() && !isCompanyTaxNumber(taxNumber)
    ? "A company tax number has 10 digits and starts with 9." : null;
  const vatError = showChecks && vatNumber.trim() && !isVatNumber(vatNumber)
    ? "A VAT number has 10 digits and starts with 4." : null;

  const goBack = () => (step > 0 ? setStep(step - 1) : safeBack(router));

  const next1 = () => {
    setShowChecks(true);
    const bad = (regNumber.trim() && !isCompanyRegNumber(regNumber)) || (taxNumber.trim() && !isCompanyTaxNumber(taxNumber));
    if (!name.trim() || bad) return;
    setShowChecks(false);
    setStep(1);
  };

  const next2 = () => {
    setShowChecks(true);
    if (vatNumber.trim() && !isVatNumber(vatNumber)) return;
    setShowChecks(false);
    setStep(2);
  };

  // Step 3 Next or Skip for now: save the company, then the free trial.
  const saveCompany = async (skipSbc: boolean) => {
    setSaving(true);
    try {
      await create({
        name,
        registration_number: regNumber,
        income_tax_number: taxNumber.replace(/\s/g, ""),
        vat_number: vatNumber.replace(/\s/g, ""),
        year_end_month: yearEnd,
        staff_band: staffBand,
        owners_all_people: skipSbc ? null : allPeople,
        owners_hold_other_shares: skipSbc ? null : otherShares,
        investment_or_personal_services_over_20pct: skipSbc ? null : over20,
        sbc_checked_at: skipSbc || allPeople == null ? null : new Date().toISOString(),
      });
      setStep(3);
    } catch {
      showNotice({ title: "Couldn't save your company", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const titles = ["Tell us about your company", "A few more details", "Is it a small business corporation?", "Try it free for 30 days"];

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Set up your company" showBack={step < 3} onBack={goBack} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
          <StepBars count={4} at={step} />
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.md }}>
            {titles[step]}
          </Text>

          {step === 0 && (
            <>
              <TextField label="Company name" value={name} onChange={setName} placeholder="As registered with CIPC" />
              <TextField
                label="Registration number"
                value={regNumber}
                onChange={(v) => setRegNumber(formatCompanyRegNumber(v))}
                placeholder="2024/123456/07"
                keyboardType="number-pad"
                autoCapitalize="none"
                maxLength={14}
                hint="It is on your CIPC certificate. Type the numbers only."
                error={regError}
              />
              <TextField
                label="Income tax number"
                value={taxNumber}
                onChange={(v) => setTaxNumber(digitsOnly(v))}
                placeholder="10 digits"
                keyboardType="number-pad"
                maxLength={10}
                autoCapitalize="none"
                hint="Optional. You can add it later."
                error={taxError}
              />
              <PrimaryButton label="Next" onPress={next1} disabled={!name.trim()} />
            </>
          )}

          {step === 1 && (
            <>
              <MonthField label="When does your financial year end?" month={yearEnd} onChange={setYearEnd} />
              <TextField
                label="VAT number"
                value={vatNumber}
                onChange={(v) => setVatNumber(digitsOnly(v))}
                placeholder="10 digits"
                keyboardType="number-pad"
                maxLength={10}
                autoCapitalize="none"
                hint="Only if you are registered for VAT"
                error={vatError}
              />
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>
                How many people work for you?
              </Text>
              <Choices options={STAFF_BANDS} value={staffBand} onChange={setStaffBand} />
              <PrimaryButton label="Next" onPress={next2} />
            </>
          )}

          {step === 2 && (
            <>
              <Text style={{ fontSize: 14.5, color: colour.textSub, lineHeight: 21, marginBottom: space.md }}>
                If it is, the company pays less tax and can write off equipment faster. We check the R20 million income limit for you.
              </Text>
              <YesNoQuestion title="Are all the owners people?" sub="Not other companies or trusts." value={allPeople} onChange={setAllPeople} />
              <YesNoQuestion
                title="Do any owners also own shares in another company?"
                sub="Shares listed on a stock exchange, unit trusts and some co-operatives don't count."
                value={otherShares}
                onChange={setOtherShares}
              />
              <YesNoQuestion
                title="Does 20% or more of the income come from investments or personal services?"
                sub="Personal services means work the owners do themselves, like consulting."
                value={over20}
                onChange={setOver20}
              />
              <PrimaryButton
                label={saving ? "Saving..." : "Next"}
                onPress={() => saveCompany(false)}
                disabled={saving || allPeople == null || otherShares == null || over20 == null}
              />
              <Text style={{ fontSize: 13, color: colour.textSub, textAlign: "center", marginTop: space.lg }}>Not sure?</Text>
              <SecondaryButton label="Skip for now" onPress={() => !saving && saveCompany(true)} />
            </>
          )}

          {step === 3 && (
            <>
              <Text style={{ fontSize: 14.5, color: colour.textSub, lineHeight: 21, marginBottom: space.lg }}>
                Pick a plan next. You only pay if you keep using it.
              </Text>
              {TRIAL_STEPS.map((t, i) => (
                <View key={t.title} style={{ flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 14 }}>
                  <View style={{
                    width: 32, height: 32, borderRadius: radius.md, backgroundColor: colour.primary,
                    alignItems: "center", justifyContent: "center",
                  }}>
                    <Text style={{ color: colour.white, fontWeight: "800", fontSize: 14 }}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>{t.title}</Text>
                    {t.sub && <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2, lineHeight: 18 }}>{t.sub}</Text>}
                  </View>
                </View>
              ))}
              <PrimaryButton
                label="Start my free month"
                onPress={() => router.replace({ pathname: "/company-plans", params: { plan: planForStaffBand(staffBand) } } as any)}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
