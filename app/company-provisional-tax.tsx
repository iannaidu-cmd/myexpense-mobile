// Phase 2, C14: Company provisional tax (IRP6). Companies pay company tax in
// advance, twice a year: the 1st payment is half the year's estimate, the 2nd
// is the estimate less what was paid, and the top-up is optional once the
// year's figures are final. The year's estimate is the same sum as company
// Home (lib/companyFigures.ts). Dates from lib/sarsDates.ts.
// Opens from "Company tax this year" on company Home, Reports and C15.
// A company on turnover tax sees "Turnover tax payments": two TT02 payments,
// no top-up and no IRP6 figures. Paid marks are saved by period (1, 2, 3),
// so they carry over whichever way the payments are named.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { DateRow } from "@/components/DateRow";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { TT02_CHECKED, TT02_EXPLAINER, TT02_SOURCE, companyTaxFor, periodName, provisionalPlan, type ProvisionalPlan } from "@/lib/companyFigures";
import { companyYearForLabel, type CompanyYear } from "@/lib/companyYear";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import { companySarsDatesFor, fmtShortDate, SARS_DATES_CHECKED } from "@/lib/sarsDates";
import { companyTaxService, type ProvisionalPayment } from "@/services/companyTaxService";
import { assetService } from "@/services/assetService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SOURCE = "SARS provisional tax page";
const PERIOD_NAME = { 1: "1st payment", 2: "2nd payment", 3: "Top-up payment" } as const;
type Period = 1 | 2 | 3;

/** Due dates for the year's three payments. */
function dueDates(yearEndMonth: number, y: CompanyYear): Record<Period, Date> {
  // Every date for the years around this one; pick this year's by id.
  const all = companySarsDatesFor({ yearEndMonth, hasPayroll: false, today: new Date(y.start.getFullYear() - 1, y.start.getMonth(), 1) });
  const find = (p: number) => all.find((d) => d.id === `co-irp6-${p}-${y.endYear}`)?.date ?? y.end;
  return { 1: find(1), 2: find(2), 3: find(3) };
}

export default function CompanyProvisionalTaxScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const year = company ? companyYearForLabel(company.year_end_month, taxYear) : null;

  const [tax, setTax] = useState<number | null>(null);
  const [taxable, setTaxable] = useState(0);
  const [basis, setBasis] = useState("");
  // A company on turnover tax pays two interim payments and no top-up.
  const [turnover, setTurnover] = useState(false);
  const [payments, setPayments] = useState<ProvisionalPayment[]>([]);
  const [failed, setFailed] = useState(false);
  const [marking, setMarking] = useState<Period | null>(null);
  const [showFigures, setShowFigures] = useState(false);

  const load = useCallback(async () => {
    if (!userId || !company || !year) return;
    try {
      const [totals, paid, allowances] = await Promise.all([
        companyTaxService.yearTotals(userId, company, year),
        companyTaxService.provisionalPayments(company.id, year.endYear),
        assetService.allowancesForYear(company, year).catch(() => 0),
      ]);
      const r = companyTaxFor(totals, company, allowances, year.endIso);
      setTax(r.tax);
      setTaxable(r.taxableIncome);
      setBasis(r.basis);
      setTurnover(r.onTurnoverTax);
      setPayments(paid);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    // year is derived from these two.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, company, taxYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!company || !year) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Provisional tax" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its provisional tax.</Text>
      </SafeAreaView>
    );
  }

  const due = dueDates(company.year_end_month, year);
  const today = new Date();
  const yearEnded = today > year.end;
  const plan: ProvisionalPlan | null = tax == null ? null : provisionalPlan(tax, payments, yearEnded);
  // The payment to make next: the first unpaid one whose date hasn't gone,
  // or the top-up once the year has ended and more is owed.
  const next: Period | null = !plan
    ? null
    : plan.first.paid == null && today <= due[1]
      ? 1
      : plan.second.paid == null && !yearEnded
        ? 2
        : !turnover && plan.topUp.paid == null && plan.topUp.estimate > 0
          ? 3
          : plan.second.paid == null
            ? 2
            : null;
  const amountOf = (p: Period) => (!plan ? 0 : p === 1 ? plan.first.estimate : p === 2 ? plan.second.estimate : plan.topUp.estimate);

  if (marking && plan) {
    return (
      <MarkAsPaid
        period={marking}
        turnover={turnover}
        suggested={amountOf(marking)}
        existing={payments.find((p) => p.period === marking) ?? null}
        onBack={() => setMarking(null)}
        onSave={async (v) => {
          if (!userId) return;
          await companyTaxService.markProvisionalPaid(userId, company.id, { endYear: year.endYear, ...v });
          setMarking(null);
          await load();
          const after = provisionalPlan(tax ?? 0, [...payments.filter((p) => p.period !== v.period), { period: v.period, amount: v.amount }], yearEnded);
          showNotice({ title: `Saved. ${rand(after.paidSoFar)} paid in advance for ${year.label}.` });
        }}
      />
    );
  }

  const row = (p: Period, sub: string, amount: number, status: string, statusTone: string, last = false) => (
    <View
      key={p}
      style={{ flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>{periodName(p, turnover)}</Text>
        <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{sub}</Text>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={{ fontSize: 15.5, fontWeight: "800", color: colour.text }}>{rand(amount)}</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: statusTone, marginTop: 2 }}>{status}</Text>
      </View>
    </View>
  );
  const paidLine = (p: number | null, date?: string) =>
    p != null ? `Paid ${date ? new Date(date).toLocaleDateString("en-ZA", { day: "numeric", month: "short" }) : ""}`.trim() : null;
  const paidRow = (p: Period) => payments.find((x) => x.period === p);
  const feb = company.year_end_month === 2;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={turnover ? "Turnover tax payments" : "Provisional tax"} subtitle={`${company.name} · ${year.label}`} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {failed && tax == null ? (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn't load your figures. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        ) : !plan ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : (
          <>
            <View style={{ backgroundColor: colour.heroEmployerBg, borderRadius: 26, padding: 20, marginBottom: space.md }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2, flex: 1 }}>
                  {next ? `${periodName(next, turnover)}, due ${fmtShortDate(due[next])}` : `All payments made for ${year.label}`}
                </Text>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.gold }}>Estimate</Text>
              </View>
              <Text style={{ fontSize: 34, fontWeight: "800", color: colour.onNoir, marginTop: 6, letterSpacing: -0.5 }}>
                {rand(next ? amountOf(next) : plan.paidSoFar)}
              </Text>
              <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
                {next === 2 && plan.first.paid != null
                  ? `Company tax for the year ${rand(tax ?? 0)}, less the ${rand(plan.first.paid)} already paid.`
                  : next === 1
                    ? `Half of the company tax for the year, ${rand(tax ?? 0)}.`
                    : next === 3
                      ? `Company tax for the year ${rand(tax ?? 0)}, less the ${rand(plan.paidSoFar)} already paid.`
                      : `Paid in advance. Company tax for the year ${rand(tax ?? 0)}.`}
              </Text>
              <Text style={{ fontSize: 12, color: colour.onNoir2, marginTop: 4 }}>{basis}</Text>
            </View>

            <Card style={{ paddingVertical: 2 }}>
              {row(
                1,
                `Due ${fmtShortDate(due[1])}`,
                plan.first.paid ?? plan.first.estimate,
                paidLine(plan.first.paid, paidRow(1)?.paid_on) ?? (today > due[1] ? "Not marked as paid" : "To pay"),
                plan.first.paid != null ? colour.statusGood : colour.statusDue,
              )}
              {row(
                2,
                `Due ${fmtShortDate(due[2])}`,
                plan.second.paid ?? plan.second.estimate,
                paidLine(plan.second.paid, paidRow(2)?.paid_on) ?? (yearEnded ? "Not marked as paid" : "To pay"),
                plan.second.paid != null ? colour.statusGood : colour.statusDue,
              )}
              {!turnover && row(
                3,
                `By ${fmtShortDate(due[3])}, only if you owe more`,
                plan.topUp.paid ?? plan.topUp.estimate,
                paidLine(plan.topUp.paid, paidRow(3)?.paid_on) ?? "Optional",
                plan.topUp.paid != null ? colour.statusGood : colour.textSub,
                true,
              )}
            </Card>

            <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20, marginTop: 4 }}>
              {turnover
                ? `${TT02_EXPLAINER} We work out each amount from the sales you add.`
                : "Companies pay company tax in advance, twice a year, on an IRP6 return. We work out each amount from the income and expenses you add."}
              {feb || turnover ? "" : " The top-up is due six months after your year end."}
            </Text>

            {showFigures && !turnover && (
              <Card style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: 6 }}>Your IRP6 figures</Text>
                <Figure label="Year of assessment" value={String(year.endYear)} />
                <Figure label="Period" value={next ? PERIOD_NAME[next] : PERIOD_NAME[2]} />
                <Figure label="Estimated taxable income" value={rand(taxable)} />
                <Figure label="Tax on estimated taxable income" value={rand(tax ?? 0)} />
                <Figure label="Previous provisional payments" value={rand(plan.paidSoFar)} />
                <Figure label="Amount payable" value={rand(next ? amountOf(next) : 0)} last />
                <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 8, lineHeight: 18 }}>
                  Type these into the IRP6 on eFiling. Labelled Estimate: check them against your records first.
                </Text>
              </Card>
            )}

            <SourceLine source={turnover ? TT02_SOURCE : SOURCE} checked={turnover ? TT02_CHECKED : SARS_DATES_CHECKED} />
            {!turnover && <PrimaryButton
              label={showFigures ? "Hide my IRP6 figures" : "Get my IRP6 figures"}
              onPress={() => {
                if (!showFigures) showNotice({ title: "Your IRP6 figures are ready to type into eFiling." });
                setShowFigures((v) => !v);
              }}
            />}
            <SecondaryButton label="Mark as paid" onPress={() => setMarking(next ?? 2)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Figure({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 9, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14, color: colour.textSub }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

function MarkAsPaid({
  period, turnover, suggested, existing, onBack, onSave,
}: {
  period: Period;
  turnover: boolean;
  suggested: number;
  existing: ProvisionalPayment | null;
  onBack: () => void;
  onSave: (v: { period: Period; amount: number; paidOn: string; reference: string | null }) => Promise<void>;
}) {
  const [which, setWhich] = useState<Period>(period);
  const [amount, setAmount] = useState(String(Math.round(existing?.amount ?? suggested) || ""));
  const [paidOn, setPaidOn] = useState(existing?.paid_on ?? localISODate(new Date()));
  const [reference, setReference] = useState(existing?.payment_reference ?? "");
  const [saving, setSaving] = useState(false);
  const value = Number(amount);
  const ok = Number.isFinite(value) && value > 0 && value <= 9_999_999_999.99;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Mark as paid" showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>Which payment</Text>
        {((turnover ? [1, 2] : [1, 2, 3]) as Period[]).map((p) => (
          <OptionRow
            key={p}
            option={{ value: p, title: p === 3 ? "Top-up payment" : turnover ? periodName(p, true) : `${p === 1 ? "1st" : "2nd"} provisional payment` }}
            selected={which === p}
            onPress={() => setWhich(p)}
          />
        ))}
        <View style={{ height: space.sm }} />
        <TextField
          label="Amount paid"
          value={amount}
          onChange={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <DateRow label="Date paid" value={paidOn} onChange={setPaidOn} />
        <View style={{ height: space.md }} />
        <TextField
          label="SARS payment reference"
          hint={turnover ? "The payment reference number from your TT02." : "On your eFiling payment confirmation."}
          value={reference}
          onChange={setReference}
          autoCapitalize="characters"
          maxLength={40}
        />
        <PrimaryButton
          label={saving ? "Saving..." : "Save"}
          disabled={!ok || saving}
          onPress={async () => {
            setSaving(true);
            try {
              await onSave({ period: which, amount: value, paidOn, reference: reference || null });
            } catch {
              showNotice({ title: "Couldn't save the payment", message: "Please check your internet connection and try again." });
            } finally {
              setSaving(false);
            }
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
