// Phase 2, brief phase 6 (F2): help someone register for turnover tax.
// SARS has no way for an app to register a person, so this screen gets them
// ready: the last day to send it, the TT01 details MyExpense already holds
// (in the form's order, selectable to copy), what else to have ready, and
// the two ways to send it (SOQS online, or a TT01 by email or appointment).
// The person then marks it sent, and later registered, from SARS's letter.
// Reminders go out 14 and 3 days before the last day while it isn't sent.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { TAXATION_LAWS_2026_IN_FORCE } from "@/lib/taxRules";
import { Card, PrimaryButton, Row, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate, localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import { fmtShortDate } from "@/lib/sarsDates";
import {
  EMPTY_PERSONAL_TURNOVER_ANSWERS,
  personalTurnoverResult,
  salesSummary,
  type PersonalTurnoverAnswers,
} from "@/lib/turnoverPersonal";
import {
  SARS_EBOOKING_URL,
  SARS_EMAIL_LIMIT_MB,
  SOQS_TURNOVER_URL,
  TT01_FORM_URL,
  TT01_HAVE_READY,
  TURNOVER_HOW_TO_REGISTER_SOURCE,
  TURNOVER_REGISTER_CHECKED,
  registerStatus,
  registrationDeadline,
  tt01EmailLink,
  tt01Lines,
} from "@/lib/turnoverRegister";
import { validateDate } from "@/lib/validation";
import { incomeService } from "@/services/incomeService";
import { scheduleTurnoverRegisterReminders } from "@/services/notificationService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import type { Profile } from "@/types/database";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function TurnoverRegisterScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const activeTaxYear = useExpenseStore((s) => s.activeTaxYear);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sales, setSales] = useState(0);
  const [startInput, setStartInput] = useState("");
  const [editingStart, setEditingStart] = useState(false);
  const [letterInput, setLetterInput] = useState("");
  const [askLetter, setAskLetter] = useState(false);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let live = true;
      setFailed(false);
      Promise.all([profileService.getProfile(user.id), incomeService.getIncome(user.id, activeTaxYear)])
        .then(([p, rows]) => {
          if (!live) return;
          setProfile(p);
          setSales(salesSummary(rows).sales);
          setStartInput(p?.turnover_business_started_on ? isoToDisplayDate(p.turnover_business_started_on) : "");
        })
        .catch(() => { if (live) setFailed(true); })
        .finally(() => { if (live) setLoading(false); });
      return () => { live = false; };
    }, [user, activeTaxYear]),
  );

  // Reminders follow the status: on while someone who may qualify hasn't
  // sent it, off once it is sent or registered.
  useEffect(() => {
    if (!profile) return;
    const a = { ...EMPTY_PERSONAL_TURNOVER_ANSWERS, ...((profile.turnover_tax_answers as Partial<PersonalTurnoverAnswers> | null) ?? {}) };
    const remind =
      personalTurnoverResult(a, sales).status === "may_qualify" &&
      registerStatus(profile.turnover_tax_applied_on, profile.turnover_tax_registered_on) === "not_sent";
    scheduleTurnoverRegisterReminders(remind ? registrationDeadline(profile.turnover_business_started_on).due : null);
  }, [profile, sales]);

  const shell = (body: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Register for turnover tax" showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>{body}</ScrollView>
    </SafeAreaView>
  );
  const h = (t: string) => <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text, marginBottom: 6 }}>{t}</Text>;
  const p = (t: string, top = 0) => (
    <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginTop: top }}>{t}</Text>
  );

  if (loading) return shell(<ActivityIndicator color={colour.primary} style={{ marginTop: 40 }} />);
  if (failed || !profile || !user)
    return shell(
      <Card>
        {h("Couldn't load your details")}
        {p("Please check your internet connection and try again.")}
      </Card>,
    );

  const answers: PersonalTurnoverAnswers = {
    ...EMPTY_PERSONAL_TURNOVER_ANSWERS,
    ...((profile.turnover_tax_answers as Partial<PersonalTurnoverAnswers> | null) ?? {}),
  };
  const check = personalTurnoverResult(answers, sales);
  if (check.status !== "may_qualify") {
    return shell(
      <Card>
        {h(check.status === "does_not_qualify" ? "Turnover tax is not open to you" : "Do the turnover tax check first")}
        {p(
          check.status === "does_not_qualify"
            ? check.reason
            : "The TT01 form starts with SARS's quick test. Do the check in MyExpense first, so you know you qualify.",
        )}
        <View style={{ marginTop: space.md }}>
          <PrimaryButton
            label={check.status === "does_not_qualify" ? "Change my answers" : "Do the check"}
            onPress={() => router.replace("/turnover-check" as any)}
          />
        </View>
      </Card>,
    );
  }

  const status = registerStatus(profile.turnover_tax_applied_on, profile.turnover_tax_registered_on);
  const deadline = registrationDeadline(profile.turnover_business_started_on);
  const lines = tt01Lines({
    fullName: profile.full_name,
    businessName: profile.business_name,
    taxNumber: profile.tax_number,
    vatRegistered: profile.vat_registered,
    vatNumber: profile.vat_number,
    email: user.email ?? null,
    phone: profile.phone,
    startedOn: profile.turnover_business_started_on ?? null,
    inPartnership: answers.in_partnership,
  });
  const missing = lines.filter((l) => l.value == null);

  const save = async (patch: Parameters<typeof profileService.updateProfile>[1], done?: string) => {
    setSaving(true);
    try {
      const next = await profileService.updateProfile(user.id, patch);
      setProfile(next);
      if (done) showNotice({ title: done });
      return true;
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveStart = async () => {
    const isoDate = displayDateToISO(startInput.trim());
    const err = validateDate(isoDate, { allowFuture: false, fieldName: "The date your business started" });
    if (err) {
      showNotice({ title: "Check the date", message: err });
      return;
    }
    if (await save({ turnover_business_started_on: isoDate })) setEditingStart(false);
  };

  const saveRegistered = async () => {
    const isoDate = displayDateToISO(letterInput.trim());
    const err = validateDate(isoDate, { allowFuture: true, fieldName: "The date in SARS's letter" });
    if (err) {
      showNotice({ title: "Check the date", message: err });
      return;
    }
    if (await save({ turnover_tax_registered_on: isoDate }, "Saved. MyExpense now knows you are on turnover tax.")) {
      router.replace("/turnover-check" as any);
    }
  };

  const statusText =
    status === "registered"
      ? `Registered from ${fmtShortDate(new Date(profile.turnover_tax_registered_on + "T00:00:00"))}`
      : status === "sent"
        ? `Sent on ${fmtShortDate(new Date(profile.turnover_tax_applied_on + "T00:00:00"))}. SARS will send you a letter with the outcome.`
        : "Not sent yet";

  return shell(
    <>
      <Card>
        <Row label="Your application" value={status === "registered" ? "Registered" : status === "sent" ? "Sent" : "Not sent"} strong />
        {p(statusText, 2)}
      </Card>

      {status === "not_sent" && (
        <Card>
          {h(`Send it by ${fmtShortDate(deadline.due)}`)}
          {deadline.kind === "new"
            ? p("Your business started this tax year. A new business has two months from the day it started to register.")
            : deadline.missedNewBusinessWindow
              ? p(`More than two months have passed since your business started, so turnover tax can start from the ${deadline.fromTaxYear} tax year. ${TAXATION_LAWS_2026_IN_FORCE ? "Apply before that tax year ends." : "Apply before it starts on 1 March."}`)
              : p(`Turnover tax would start from the ${deadline.fromTaxYear} tax year. ${TAXATION_LAWS_2026_IN_FORCE ? "Apply before that tax year ends." : "Apply before it starts on 1 March."}`)}
          {p("If the last day is a weekend or public holiday, send it by the business day before. We'll remind you 2 weeks and 3 days before.", 8)}
        </Card>
      )}

      <Card>
        {h("Your details for the form")}
        {p("Tap and hold a detail to copy it.")}
        {lines.map((l) =>
          l.fix === "start_date" && (l.value == null || editingStart) ? (
            <View key={l.label} style={{ marginTop: space.md }}>
              <TextField
                label="Date your business started"
                hint="The day you started trading. DD/MM/YYYY"
                value={startInput}
                onChange={(t) => setStartInput(formatDateInputDDMMYYYY(t))}
                placeholder="DD/MM/YYYY"
                keyboardType="number-pad"
              />
              <PrimaryButton label={saving ? "Saving..." : "Save the date"} onPress={() => !saving && saveStart()} disabled={!startInput} />
            </View>
          ) : (
            <View key={l.label} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colour.borderLight }}>
              <Text style={{ fontSize: 12.5, color: colour.textSub }}>{l.label}</Text>
              <Text
                selectable
                onPress={l.fix === "start_date" ? () => setEditingStart(true) : undefined}
                style={{ fontSize: 15.5, fontWeight: "700", color: l.value == null ? colour.danger : colour.text, marginTop: 2 }}
              >
                {l.value ?? "Missing"}
              </Text>
            </View>
          ),
        )}
        {missing.some((l) => l.fix === "profile") && (
          <View style={{ marginTop: space.md }}>
            {p("Some details are missing. SARS treats an application with missing details as not sent until it is complete.")}
            <View style={{ marginTop: space.sm }}>
              <SecondaryButton label="Add them to my profile" onPress={() => router.push("/profile" as any)} />
            </View>
          </View>
        )}
      </Card>

      <Card>
        {h("Have these ready too")}
        {TT01_HAVE_READY.map((t) => (
          <Text key={t} style={{ fontSize: 14, color: colour.text, lineHeight: 20, marginTop: 6 }}>
            {t}
          </Text>
        ))}
        {p("MyExpense doesn't keep these.", 8)}
      </Card>

      {status !== "registered" && (
        <>
          <Card>
            {h("Way 1: Register online")}
            {p("Fill in the turnover tax form on the SARS Online Query System (SOQS). Copy your details from above.")}
            <View style={{ marginTop: space.md }}>
              <PrimaryButton label="Open SOQS" onPress={() => Linking.openURL(SOQS_TURNOVER_URL)} />
            </View>
          </Card>

          <Card>
            {h("Way 2: Send a TT01 form")}
            {p("Fill in and sign the TT01 form. Email it to SARS, or take it to an appointment at a SARS branch.")}
            {p(`SARS replies to an email with a case number. Keep the email under ${SARS_EMAIL_LIMIT_MB}MB.`, 8)}
            <View style={{ marginTop: space.md }}>
              <SecondaryButton label="Open the TT01 form" onPress={() => Linking.openURL(TT01_FORM_URL)} />
              <SecondaryButton
                label="Email it to SARS"
                onPress={() =>
                  Linking.openURL(tt01EmailLink({ fullName: profile.full_name, taxNumber: profile.tax_number })).catch(() =>
                    showNotice({ title: "No email app found", message: "Email your signed form to contactus@sars.gov.za." }),
                  )
                }
              />
              <SecondaryButton label="Book a SARS appointment" onPress={() => Linking.openURL(SARS_EBOOKING_URL)} />
            </View>
          </Card>
        </>
      )}

      <SourceLine source={TURNOVER_HOW_TO_REGISTER_SOURCE} checked={TURNOVER_REGISTER_CHECKED} />

      {status === "not_sent" && (
        <PrimaryButton
          label={saving ? "Saving..." : "I have sent my application"}
          onPress={() => !saving && save({ turnover_tax_applied_on: localISODate(new Date()) }, "Saved. We'll stop the reminders.")}
        />
      )}
      {status === "sent" && !askLetter && (
        <>
          <PrimaryButton label="SARS has registered me" onPress={() => setAskLetter(true)} />
          <SecondaryButton
            label={saving ? "Saving..." : "I haven't sent it yet"}
            onPress={() => !saving && save({ turnover_tax_applied_on: null })}
          />
        </>
      )}
      {status === "sent" && askLetter && (
        <Card>
          <TextField
            label="Registered from"
            hint="The date turnover tax starts, from SARS's letter. DD/MM/YYYY"
            value={letterInput}
            onChange={(t) => setLetterInput(formatDateInputDDMMYYYY(t))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
          />
          <PrimaryButton label={saving ? "Saving..." : "Save"} onPress={() => !saving && saveRegistered()} disabled={!letterInput} />
        </Card>
      )}
    </>,
  );
}
