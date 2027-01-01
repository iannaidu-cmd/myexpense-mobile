// Phase 2, extra 3: loans between the open company and its owners. Lists each
// loan with what is owed at the end of the company's year, and adds a new one.
// Opens from the company's Reports and the owner's Me tab. Rules in
// lib/ownerLoans.ts. Behind phase2_breaks, company workspace only.
import { TextField } from "@/components/CompanyUi";
import { Card, ListRow, NumberField, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { companyYearForLabel } from "@/lib/companyYear";
import { safeBack } from "@/lib/navigation";
import { balanceOn, loanYear, type LoanDirection, type LoanReason } from "@/lib/ownerLoans";
import { ownerLoanService, type LoanEntryRow, type OwnerLoanRow } from "@/services/ownerLoanService";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const DIRECTIONS: { value: LoanDirection; title: string; sub: string }[] = [
  { value: "company_lent", title: "The company lent money to them", sub: "They owe the company" },
  { value: "owner_lent", title: "They lent money to the company", sub: "The company owes them" },
];
const REASONS: { value: LoanReason; title: string; sub: string }[] = [
  { value: "shares", title: "Because they own shares", sub: "Cheap interest can be a deemed dividend" },
  { value: "employment", title: "As an employee on the payroll", sub: "Cheap interest is taxed through their pay" },
];
const YES_NO: { value: boolean; title: string }[] = [
  { value: true, title: "Yes" },
  { value: false, title: "No" },
];

export default function OwnerLoansScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [loans, setLoans] = useState<OwnerLoanRow[] | null>(null);
  const [entries, setEntries] = useState<Record<string, LoanEntryRow[]>>({});
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [direction, setDirection] = useState<LoanDirection | null>(null);
  const [reason, setReason] = useState<LoanReason | null>(null);
  const [resident, setResident] = useState<boolean | null>(null);
  const [rate, setRate] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!company) return;
    try {
      const [l, e] = await Promise.all([ownerLoanService.loans(company.id), ownerLoanService.entries(company.id)]);
      setLoans(l);
      setEntries(e);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [company]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const header = <MXHeader title="Loans with owners" subtitle={company?.name} showBack onBack={() => safeBack(router)} />;
  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its loans.</Text>
      </SafeAreaView>
    );
  }
  const year = companyYearForLabel(company.year_end_month, taxYear);
  const rateValue = Number(rate || "0");
  const rateError = rate.trim() && !(rateValue >= 0 && rateValue <= 100) ? "Enter a rate from 0 to 100." : null;
  const ok =
    !!name.trim() && !!direction && resident !== null && !rateError &&
    (direction === "owner_lent" || !!reason);

  const add = async () => {
    if (!ok || !direction) return;
    setSaving(true);
    try {
      const loan = await ownerLoanService.addLoan(company.id, {
        personName: name, direction, reason, resident: resident!, interestRate: rateValue,
      });
      setAdding(false);
      setName(""); setDirection(null); setReason(null); setResident(null); setRate("");
      router.push(`/owner-loan?id=${loan.id}` as any);
      showNotice({ title: "Loan added. Now add the money lent.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't add this loan", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          Money the company lent to an owner, or an owner lent to the company. What is owed goes on the company&apos;s tax return. If an owner pays less interest than SARS&apos;s rate, the interest they don&apos;t pay is taxed.
        </Text>

        {loans === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}
        {failed && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load the loans. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}

        {loans && loans.length > 0 && (
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
            paddingHorizontal: space.md, marginBottom: space.md,
          }}>
            {loans.map((l, i) => {
              const es = entries[l.id] ?? [];
              const owed = balanceOn(es, year.endIso);
              const y = loanYear(l, es, year.startIso, year.endIso);
              const who = l.direction === "company_lent" ? "Owes the company" : "The company owes them";
              const extra = y.tax === "deemed_dividend" && y.forgone > 0
                ? ` · deemed dividend ${rand(y.forgone)}`
                : y.tax === "fringe_benefit" && y.forgone > 0 ? ` · taxed through pay ${rand(y.forgone)}` : "";
              return (
                <ListRow
                  key={l.id}
                  title={l.person_name}
                  sub={`${who} at ${year.label} year end${extra}`}
                  value={rand(owed)}
                  onPress={() => router.push(`/owner-loan?id=${l.id}` as any)}
                  last={i === loans.length - 1}
                />
              );
            })}
          </View>
        )}

        {loans && loans.length === 0 && !adding && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>No loans yet</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              Add a loan if the company paid money to an owner that they must pay back, or an owner put money into the company as a loan.
            </Text>
          </Card>
        )}

        {loans && (adding ? (
          <View style={{ marginTop: space.md }}>
            <TextField label="Owner's name" value={name} onChange={setName} maxLength={80} />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>Who lent the money?</Text>
            {DIRECTIONS.map((d) => (
              <OptionRow key={d.value} option={d} selected={direction === d.value} onPress={() => setDirection(d.value)} />
            ))}
            {direction === "company_lent" && (
              <>
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginTop: space.md, marginBottom: 8 }}>Why did they get the loan?</Text>
                {REASONS.map((r) => (
                  <OptionRow key={r.value} option={r} selected={reason === r.value} onPress={() => setReason(r.value)} />
                ))}
              </>
            )}
            {direction && (
              <>
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginTop: space.md, marginBottom: 8 }}>Do they live in South Africa?</Text>
                {YES_NO.map((o) => (
                  <OptionRow key={String(o.value)} option={o} selected={resident === o.value} onPress={() => setResident(o.value)} />
                ))}
                <View style={{ marginTop: space.md }}>
                  <NumberField
                    label="Interest the loan charges (% a year)"
                    hint="Enter 0 if the loan is interest-free."
                    value={rate}
                    onChange={setRate}
                  />
                  {rateError && <Text style={{ fontSize: 12.5, color: colour.danger, marginTop: -8, marginBottom: space.md }}>{rateError}</Text>}
                </View>
              </>
            )}
            <PrimaryButton label={saving ? "Adding..." : "Add loan"} disabled={!ok || saving} onPress={add} />
            <SecondaryButton label="Cancel" onPress={() => setAdding(false)} />
          </View>
        ) : (
          <PrimaryButton label="Add a loan" onPress={() => setAdding(true)} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
