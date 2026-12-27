// Phase 2, D2: Invite someone. Their email and what they can do (Staff or
// Admin). The company-team edge function adds the invite and emails them;
// they see it in the app when they sign in with that email (D3).
import { TextField } from "@/components/CompanyUi";
import { Card, OptionRow, PrimaryButton, SecondaryButton, type Option } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet } from "@/components/TeamUi";
import { PLAN_INFO, isCompanyPlan, type CompanyPlan } from "@/lib/companyPlans";
import { safeBack } from "@/lib/navigation";
import { TEAM_ERRORS, teamErrorCode, teamService } from "@/services/teamService";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const ROLES: Option<"staff" | "admin">[] = [
  { value: "staff", title: "Staff", sub: "Log trips and send their work costs to you" },
  { value: "admin", title: "Admin", sub: "Also approve and pay back claims" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEXT_PLAN: Record<CompanyPlan, CompanyPlan | null> = { starter: "growth", growth: "plus", plus: null };

export default function InviteMemberScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"staff" | "admin">("staff");
  const [checks, setChecks] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ email: string; emailed: boolean } | null>(null);
  const [fullPlan, setFullPlan] = useState<CompanyPlan | null | undefined>(undefined);

  const emailError = checks && !EMAIL_RE.test(email.trim()) ? "Add their email address." : null;

  const send = async () => {
    if (!company) return;
    setChecks(true);
    if (!EMAIL_RE.test(email.trim())) return;
    setSending(true);
    try {
      const emailed = await teamService.invite(company.id, email, role);
      setSent({ email: email.trim().toLowerCase(), emailed });
    } catch (e) {
      const code = teamErrorCode(e);
      if (code === "team_full") {
        const p = await teamService.planOf(company.id).catch(() => null);
        setFullPlan(isCompanyPlan(p) ? p : null);
      } else {
        showNotice({
          title: code ? TEAM_ERRORS[code]! : "Couldn't send the invite",
          message: code ? undefined : "Please check your internet connection and try again.",
        });
      }
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Invite someone" showBack onBack={() => safeBack(router)} />
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <Card>
            <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3 }}>Invite sent</Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
              {sent.emailed
                ? `We emailed ${sent.email}. They join once they say yes in the app.`
                : `We couldn't email ${sent.email} just now. They see the invite when they sign in to MyExpense with that email.`}
            </Text>
          </Card>
          <PrimaryButton label="Done" onPress={() => safeBack(router)} />
          <SecondaryButton
            label="Invite someone else"
            onPress={() => {
              setSent(null);
              setEmail("");
              setRole("staff");
              setChecks(false);
            }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const next = fullPlan ? NEXT_PLAN[fullPlan] : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Invite someone" showBack onBack={() => safeBack(router)} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.lg }}>
            {`Invite someone to ${company?.name ?? "your company"}`}
          </Text>
          <TextField
            label="Their email"
            value={email}
            onChange={setEmail}
            placeholder="name@example.com"
            autoCapitalize="none"
            error={emailError}
          />
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>What can they do?</Text>
          {ROLES.map((o) => (
            <OptionRow key={o.value} option={o} selected={role === o.value} onPress={() => setRole(o.value)} />
          ))}
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.sm, lineHeight: 19 }}>
            They only see their own claims and trips. Never your company figures.
          </Text>
          <PrimaryButton label={sending ? "Sending..." : "Send invite"} onPress={send} disabled={sending || !company} />
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet
        visible={fullPlan !== undefined}
        title="Your team is full"
        sub={
          fullPlan && next
            ? `${PLAN_INFO[fullPlan].name} covers up to ${PLAN_INFO[fullPlan].people} people. ${PLAN_INFO[next].name} covers up to ${PLAN_INFO[next].people}.`
            : fullPlan
              ? `${PLAN_INFO[fullPlan].name} covers up to ${PLAN_INFO[fullPlan].people} people.`
              : "Add people on a business plan."
        }
        onClose={() => setFullPlan(undefined)}
      >
        {(next || !fullPlan) && (
          <PrimaryButton
            label={next ? `Move to ${PLAN_INFO[next].name}` : "See plans"}
            onPress={() => {
              setFullPlan(undefined);
              router.push({ pathname: "/company-plans", params: next ? { plan: next } : {} } as any);
            }}
          />
        )}
        <SecondaryButton label="Not now" onPress={() => setFullPlan(undefined)} />
      </Sheet>
    </SafeAreaView>
  );
}
