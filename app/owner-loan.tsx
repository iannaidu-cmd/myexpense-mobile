// Phase 2, extra 3: one loan between the company and an owner. Records money
// lent and paid back, and shows the year's interest at SARS's official rate
// against what the loan charges. Cheap interest on a loan to a shareholder is
// a deemed dividend (dividends tax, paid by the company); on a loan to an
// employee it is a fringe benefit taxed through their pay. Rules in
// lib/ownerLoans.ts. Behind phase2_breaks, company workspace only.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { ConfirmModal } from "@/components/ConfirmModal";
import { DateRow } from "@/components/DateRow";
import { Card, NumberField, OptionRow, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { companyYearForLabel } from "@/lib/companyYear";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import {
  OFFICIAL_RATE_CHECKED,
  OFFICIAL_RATE_LATEST_FROM,
  OFFICIAL_RATE_SOURCE,
  balanceOn,
  loanYear,
  officialRateOn,
  repaymentError,
} from "@/lib/ownerLoans";
import { fmtShortDate } from "@/lib/sarsDates";
import { companyTaxService, type Dividend } from "@/services/companyTaxService";
import { ownerLoanService, type LoanEntryRow, type OwnerLoanRow } from "@/services/ownerLoanService";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Kind = "lent" | "repaid";
const day = (iso: string) => fmtShortDate(new Date(`${iso}T00:00:00`));
const monthName = (ym: string) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-ZA", { month: "long", year: "numeric" });

export default function OwnerLoanScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const company = useActiveCompany();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [loan, setLoan] = useState<OwnerLoanRow | null>(null);
  const [entries, setEntries] = useState<LoanEntryRow[]>([]);
  const [dividends, setDividends] = useState<Dividend[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed" | "missing">("loading");
  const [kind, setKind] = useState<Kind | null>(null);
  const [amount, setAmount] = useState("");
  const [onDate, setOnDate] = useState(localISODate(new Date()));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [removeEntry, setRemoveEntry] = useState<LoanEntryRow | null>(null);
  const [removeLoan, setRemoveLoan] = useState(false);

  const load = useCallback(async () => {
    if (!company || !id) return;
    try {
      const [loans, byLoan, divs] = await Promise.all([
        ownerLoanService.loans(company.id),
        ownerLoanService.entries(company.id),
        companyTaxService.dividends(company.id),
      ]);
      const l = loans.find((x) => x.id === id) ?? null;
      setLoan(l);
      setEntries(byLoan[id] ?? []);
      setDividends(divs);
      setState(l ? "ready" : "missing");
    } catch {
      setState("failed");
    }
  }, [company, id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const header = (
    <MXHeader title={loan?.person_name ?? "Loan"} subtitle={company?.name} showBack onBack={() => safeBack(router)} />
  );
  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its loans.</Text>
      </SafeAreaView>
    );
  }

  const year = companyYearForLabel(company.year_end_month, taxYear);
  const today = localISODate(new Date());
  const owedNow = balanceOn(entries, "9999-12-31");
  const owedOnDate = balanceOn(entries, onDate);
  const typed = Number(amount || "0");
  const lentByCompany = loan?.direction === "company_lent";
  const amountError =
    !amount ? null : kind === "repaid" ? repaymentError(typed, owedOnDate) : typed > 0 ? null : "Enter an amount more than R0.";
  const ok = !!kind && typed > 0 && !amountError && !!onDate;

  const save = async () => {
    if (!loan || !ok) return;
    setSaving(true);
    try {
      await ownerLoanService.addEntry(company.id, loan.id, onDate, kind === "repaid" ? -typed : typed, note);
      setKind(null); setAmount(""); setNote(""); setOnDate(localISODate(new Date()));
      await load();
      showNotice({ title: "Saved", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't save this", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  const doRemoveEntry = async () => {
    const e = removeEntry;
    setRemoveEntry(null);
    if (!e) return;
    try {
      await ownerLoanService.removeEntry(e.id);
      await load();
    } catch {
      showNotice({ title: "Couldn't delete this", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  const doRemoveLoan = async () => {
    setRemoveLoan(false);
    if (!loan) return;
    try {
      await ownerLoanService.removeLoan(loan.id);
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't delete this loan", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  const y = loan ? loanYear(loan, entries, year.startIso, year.endIso) : null;
  const yearOver = today > year.endIso;
  const recorded = loan && y
    ? dividends.find((d) => d.recipient_name === loan.person_name && d.paid_on === year.endIso)
    : undefined;

  const recordDividend = async () => {
    if (!loan || !y || y.forgone <= 0) return;
    setSaving(true);
    try {
      await companyTaxService.addDividend(company.id, {
        recipientName: loan.person_name,
        recipientType: "sa_person",
        amount: y.forgone,
        paidOn: new Date(`${year.endIso}T00:00:00`),
      });
      await load();
      showNotice({ title: "Added to Dividends", message: "Send the dividends tax return and pay the tax from there.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't add this", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        {state === "loading" && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}
        {state === "failed" && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load this loan. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}
        {state === "missing" && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>This loan has been deleted.</Text>
          </Card>
        )}

        {state === "ready" && loan && y && (
          <>
            <Card>
              <Row label={lentByCompany ? "Owes the company now" : "The company owes them now"} value={rand(owedNow)} strong />
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
                {lentByCompany ? "The company lent this money" : "They lent this money to the company"}
                {lentByCompany && loan.reason ? (loan.reason === "shares" ? ", because they own shares" : ", as an employee") : ""}
                {`. Interest charged: ${Number(loan.interest_rate)}% a year.`}
              </Text>
            </Card>

            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.lg, marginBottom: 8 }}>
              {`${year.label} year (${day(year.startIso)} to ${day(year.endIso)})`}
            </Text>
            <Card>
              <Row label="Owed at the start" value={rand(y.opening)} />
              <Row label={lentByCompany ? "Lent in the year" : "Borrowed in the year"} value={rand(y.lent)} />
              <Row label="Paid back in the year" value={rand(y.repaid)} />
              <Row label="Owed at the year end" value={rand(y.closing)} strong />
              {lentByCompany && (
                <>
                  <Row label="Interest at SARS's rate" value={rand(y.officialInterest)} />
                  <Row label="Interest the loan charges" value={rand(y.chargedInterest)} />
                  <Row label="Interest not paid" value={rand(y.forgone)} strong />
                </>
              )}
            </Card>

            {lentByCompany && y.tax === "deemed_dividend" && y.forgone > 0 && (
              <Card style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Taxed as a dividend</Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
                  {`The interest ${loan.person_name} did not pay, ${rand(y.forgone)}, counts as a dividend paid on ${day(year.endIso)}. The company pays dividends tax of ${rand(y.dividendsTax)} on it.`}
                </Text>
                {recorded ? (
                  <Text style={{ fontSize: 13.5, color: colour.text, marginTop: space.sm }}>
                    {`Added to Dividends: ${rand(Number(recorded.amount))}.`}
                  </Text>
                ) : yearOver ? (
                  <PrimaryButton label={saving ? "Adding..." : "Add to Dividends"} disabled={saving} onPress={recordDividend} />
                ) : (
                  <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.sm, lineHeight: 19 }}>
                    You can add this to Dividends once the year has ended. Until then the figure changes as money is lent or paid back.
                  </Text>
                )}
              </Card>
            )}

            {lentByCompany && y.tax === "fringe_benefit" && y.forgone > 0 && (
              <Card style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Taxed through their pay</Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
                  Add the interest not paid to their taxable pay each month. It goes on their payslip and tax certificate as a low-interest loan benefit. Days when they owe R3,000 or less are not taxed.
                </Text>
                <View style={{ marginTop: space.sm }}>
                  {y.months.filter((m) => m.forgone > 0).map((m) => (
                    <Row key={m.month} label={monthName(m.month)} value={rand(m.forgone)} />
                  ))}
                </View>
              </Card>
            )}

            {lentByCompany && y.tax === "none" && loan.reason === "shares" && !loan.resident && (
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.md, lineHeight: 19 }}>
                Cheap interest on a loan to someone who lives outside South Africa is not taxed as a dividend here. Other rules may apply, so check with a tax practitioner.
              </Text>
            )}

            {lentByCompany && y.usesLatestRate && (
              <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: space.md, lineHeight: 18 }}>
                {`SARS's rate from ${day(OFFICIAL_RATE_LATEST_FROM)} is ${officialRateOn(OFFICIAL_RATE_LATEST_FROM)}% a year. If SARS changes it, these figures will change.`}
              </Text>
            )}
            {lentByCompany && (
              <View style={{ marginTop: space.sm }}>
                <SourceLine source={OFFICIAL_RATE_SOURCE} checked={OFFICIAL_RATE_CHECKED} />
              </View>
            )}

            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.xl, marginBottom: 8 }}>
              Money lent and paid back
            </Text>
            {entries.length === 0 ? (
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginBottom: space.md }}>Nothing added yet.</Text>
            ) : (
              <View style={{
                backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
                paddingHorizontal: space.md, marginBottom: space.md,
              }}>
                {[...entries].reverse().map((e, i, arr) => (
                  <TouchableOpacity
                    key={e.id}
                    onLongPress={() => setRemoveEntry(e)}
                    activeOpacity={0.8}
                    style={{
                      flexDirection: "row", alignItems: "center", paddingVertical: 12,
                      borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: "600", color: colour.text }}>
                        {e.amount > 0 ? (lentByCompany ? "Lent" : "Borrowed") : "Paid back"}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
                        {day(e.on_date)}{e.note ? ` · ${e.note}` : ""}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.text }}>{rand(Math.abs(e.amount))}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {entries.length > 0 && (
              <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: -6, marginBottom: space.md }}>Press and hold an item to delete it.</Text>
            )}

            {kind === null ? (
              <>
                <PrimaryButton label={lentByCompany ? "Add money lent" : "Add money borrowed"} onPress={() => setKind("lent")} />
                {owedNow > 0 && <SecondaryButton label="Add a repayment" onPress={() => setKind("repaid")} />}
              </>
            ) : (
              <View>
                <OptionRow
                  option={{ value: "lent", title: lentByCompany ? "Money lent" : "Money borrowed" }}
                  selected={kind === "lent"}
                  onPress={() => setKind("lent")}
                />
                <OptionRow option={{ value: "repaid", title: "Paid back" }} selected={kind === "repaid"} onPress={() => setKind("repaid")} />
                <View style={{ marginTop: space.md }}>
                  <NumberField label="Amount" prefix="R" value={amount} onChange={setAmount} />
                  {amountError && <Text style={{ fontSize: 12.5, color: colour.danger, marginTop: -8, marginBottom: space.md }}>{amountError}</Text>}
                </View>
                <DateRow label="Date" value={onDate} onChange={setOnDate} />
                <View style={{ marginTop: space.md }}>
                  <TextField label="Note (optional)" value={note} onChange={setNote} maxLength={120} />
                </View>
                <PrimaryButton label={saving ? "Saving..." : "Save"} disabled={!ok || saving} onPress={save} />
                <SecondaryButton label="Cancel" onPress={() => { setKind(null); setAmount(""); setNote(""); }} />
              </View>
            )}

            <View style={{ marginTop: space.xl }}>
              <SecondaryButton label="Delete this loan" onPress={() => setRemoveLoan(true)} />
            </View>
          </>
        )}
      </ScrollView>

      <ConfirmModal
        visible={!!removeEntry}
        title="Delete this item?"
        message={removeEntry ? `${rand(Math.abs(removeEntry.amount))} on ${day(removeEntry.on_date)}` : undefined}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={doRemoveEntry}
        onCancel={() => setRemoveEntry(null)}
      />
      <ConfirmModal
        visible={removeLoan}
        title="Delete this loan?"
        message="Everything added to it is deleted too. A dividend already added to Dividends stays there."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={doRemoveLoan}
        onCancel={() => setRemoveLoan(false)}
      />
    </SafeAreaView>
  );
}
