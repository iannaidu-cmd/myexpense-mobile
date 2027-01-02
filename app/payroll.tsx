// Phase 2, C16: Payroll returns. Monthly (EMP201): the owner adds each staff
// member's gross pay for the month and MyExpense works out PAYE, UIF and SDL
// (lib/payroll.ts), takes off any young staff incentive (D7), and shares the
// EMP201 worksheet (L6). Year-end (EMP501): the mid-year and year-end checks,
// with what's entered and paid for each, and the EMP501 summary download.
// Opens from company Reports, the SARS dates EMP201 and EMP501 rows (C15)
// and their reminders. Figures are labelled Estimate unless the owner typed
// the PAYE from their payroll.
// A sole proprietor with staff (no company open, phase2_breaks) gets the same
// screen for their own PAYE number (stores/payrollEmployer.ts). Each month
// they save also makes a Staff costs expense for their ITR12.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { DateRow } from "@/components/DateRow";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet, randCents } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { emp201Rows } from "@/lib/emp201";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import {
  EMP201_SOURCE,
  EMP501_SOURCE,
  MAX_PAY_LINES,
  PAYROLL_CHECKED,
  PAYROLL_SOURCE,
  SDL_THRESHOLD,
  emp201Due,
  emp201MonthFor,
  emp201Totals,
  emp501Periods,
  emp501Summary,
  emp501YearFor,
  monthName,
  payrollFigures,
  payeYearOf,
  ymEqual,
  ymIso,
  ymLabel,
  ymShift,
  type Emp501Kind,
  type Emp501Period,
  type YearMonth,
} from "@/lib/payroll";
import { fmtShortDate } from "@/lib/sarsDates";
import { MAX_MEDICAL_MEMBERS, PART_FIELDS, ageGroupFromId, cleanParts, partsFit, type PartKey, type PayLineParts } from "@/lib/payLineParts";
import { personKey } from "@/lib/staffCertificates";
import { shareEmp201WorksheetPDF } from "@/services/emp201Service";
import { expenseService } from "@/services/expenseService";
import { broughtForwardFrom, payrollService, staffCostFor, type PayrollMonthRow, type PayrollReconciliation } from "@/services/payrollService";
import { teamService, type EtiEmployeeRow } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { usePayrollEmployer } from "@/stores/payrollEmployer";
import { STAFF_COSTS_CATEGORY } from "@/constants/categories";
import { FREE_USE_LIMIT } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Tab = "monthly" | "year-end";
const SALARIES = "Salaries and wages";

const parseMonth = (s: string | string[] | undefined): YearMonth | null => {
  const v = Array.isArray(s) ? s[0] : s;
  const m = v?.match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null;
};
const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });

export default function PayrollScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string; month?: string }>();
  const employer = usePayrollEmployer();
  const person = employer?.kind === "person";
  const userId = useAuthStore((s) => s.user?.id);
  const isPremium = useAuthStore((s) => s.isPremium);
  // What the pay is booked as: Salaries and wages for a company, Staff costs
  // for a sole proprietor. Expenses the payroll made itself aren't counted.
  const costCategory = person ? STAFF_COSTS_CATEGORY : SALARIES;

  const [tab, setTab] = useState<Tab>(params.tab === "year-end" ? "year-end" : "monthly");
  const [ym, setYm] = useState<YearMonth>(() => parseMonth(params.month) ?? emp201MonthFor());
  const [months, setMonths] = useState<PayrollMonthRow[] | null>(null);
  const [eti, setEti] = useState<EtiEmployeeRow[]>([]);
  const [recons, setRecons] = useState<PayrollReconciliation[]>([]);
  const [salaries, setSalaries] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [marking, setMarking] = useState(false);
  const [sending, setSending] = useState<Emp501Period | null>(null);
  const [summarySheet, setSummarySheet] = useState(false);
  const [busy, setBusy] = useState(false);

  const endYear = emp501YearFor();

  const load = useCallback(async () => {
    if (!employer) return;
    try {
      const [m, e, r] = await Promise.all([
        payrollService.months(employer.key),
        teamService.etiEmployees(employer.key).catch(() => [] as EtiEmployeeRow[]),
        payrollService.reconciliations(employer.key, endYear),
      ]);
      setMonths(m);
      setEti(e);
      setRecons(r);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [employer, endYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // The company's Salaries and wages expenses for the month, to check against.
  useFocusEffect(
    useCallback(() => {
      if (!userId || !employer) return;
      let live = true;
      const start = ymIso(ym);
      const end = localISODate(new Date(ym.year, ym.month, 0));
      expenseService
        .getExpensesInRange(userId, start, end)
        .then((list) => live && setSalaries(list.filter((x: any) => x.category === costCategory && !x.payroll_month_id).reduce((s: number, x: any) => s + Number(x.amount), 0)))
        .catch(() => live && setSalaries(null));
      return () => { live = false; };
    }, [userId, employer, ym, costCategory]),
  );

  const saved = months?.find((m) => ymEqual({ year: Number(m.month.slice(0, 4)), month: Number(m.month.slice(5, 7)) }, ym)) ?? null;
  const previousSaved = months?.find((m) => m.month < ymIso(ym)) ?? null;
  const previousMonthRow = months?.find((m) => m.month === ymIso(ymShift(ym, -1))) ?? null;
  const etiThisMonth = useMemo(() => emp201Rows({ employees: eti, year: ym.year, month: ym.month }).total, [eti, ym]);

  if (!employer) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Payroll returns" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its payroll returns. If you work for yourself and employ staff, choose "Self-employed" under How you earn.</Text>
      </SafeAreaView>
    );
  }

  if (editing) {
    return (
      <EditPayroll
        ym={ym}
        start={saved ?? previousSaved}
        copiedFrom={saved ? null : previousSaved}
        etiCalculated={etiThisMonth}
        etiBroughtForward={broughtForwardFrom(ym, previousMonthRow)}
        onBack={() => setEditing(false)}
        person={person}
        onSave={async (lines, names, parts, payeOverride) => {
          // A sole proprietor's month adds a Staff costs expense, so it counts
          // as one of the free plan's uses, like any other expense.
          if (person && !isPremium && userId && !saved) {
            const count = await countFreeUses(userId).catch(() => null);
            if (count !== null && count >= FREE_USE_LIMIT) {
              setEditing(false);
              router.push("/paywall-upgrade?from=expense_limit" as any);
              return;
            }
          }
          const bf = broughtForwardFrom(ym, previousMonthRow);
          const { figures } = await payrollService.saveMonth(employer.key, ym, { lines, names, parts, payeOverride, etiCalculated: etiThisMonth, etiBroughtForward: bf });
          setEditing(false);
          await load();
          const t = emp201Totals(ym, figures, { calculated: etiThisMonth, broughtForward: bf });
          showNotice({ title: `Saved. ${randCents(t.totalPayable)} to pay SARS for ${monthName(ym.month)}.` });
        }}
      />
    );
  }

  if (marking && saved) {
    const t = emp201Totals(ym, saved, { calculated: saved.eti_calculated, broughtForward: saved.eti_brought_forward });
    return (
      <MarkPaid
        title={`EMP201 for ${ymLabel(ym)}`}
        suggested={saved.amount_paid ?? t.totalPayable}
        existing={saved}
        onBack={() => setMarking(false)}
        onSave={async (v) => {
          await payrollService.markPaid(saved.id, v);
          setMarking(false);
          await load();
          showNotice({ title: `EMP201 for ${monthName(ym.month)} marked as paid.` });
        }}
      />
    );
  }

  if (sending) {
    const sent = recons.find((r) => r.kind === sending.kind);
    return (
      <MarkSent
        period={sending}
        sentOn={sent?.sent_on ?? null}
        onBack={() => setSending(null)}
        onSave={async (d) => {
          await payrollService.markSent(employer.key, sending.endYear, sending.kind, d);
          setSending(null);
          await load();
          showNotice({ title: `${sending.kind === "interim" ? "Mid-year" : "Year-end"} check marked as sent.` });
        }}
        onClear={async () => {
          await payrollService.clearSent(employer.key, sending.endYear, sending.kind);
          setSending(null);
          await load();
        }}
      />
    );
  }

  const periods = emp501Periods(endYear);
  const summaries = periods.map((p) => emp501Summary(p, months ?? []));

  const getFigures = async () => {
    if (!saved) return;
    setBusy(true);
    try {
      await shareEmp201WorksheetPDF({
        companyName: employer.name,
        year: ym.year,
        month: ym.month,
        employees: eti,
        generatedOn: new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }),
        payroll: payrollFigures(ym, saved.pay_lines, saved.paye_from_payroll ? saved.paye : null, saved.pay_line_parts),
        etiBroughtForward: saved.eti_brought_forward,
      });
      showNotice({ title: "Your EMP201 figures are ready to type into eFiling." });
    } catch {
      showNotice({ title: "Couldn't make the worksheet", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const shareSummary = async (kind: Emp501Kind, format: "pdf" | "csv") => {
    const s = summaries.find((x) => x.period.kind === kind)!;
    setBusy(true);
    try {
      if (format === "pdf") await payrollService.shareEmp501PDF(s, employer.name);
      else await payrollService.shareEmp501CSV(s, employer.name);
      setSummarySheet(false);
      showNotice({ title: "Your EMP501 summary is ready." });
    } catch {
      showNotice({ title: "Couldn't make the summary", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Payroll returns" subtitle={employer.name} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Tabs value={tab} onChange={setTab} />

        {failed && !months ? (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn't load your payroll. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        ) : !months ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : tab === "monthly" ? (
          <Monthly
            ym={ym}
            setYm={setYm}
            saved={saved}
            salaries={salaries}
            person={person}
            costLabel={costCategory}
            onEti={() => router.push("/eti-tracker" as any)}
            onEdit={() => setEditing(true)}
            onMark={() => setMarking(true)}
            onFigures={getFigures}
            busy={busy}
          />
        ) : (
          <>
            <Text style={{ fontSize: 17, fontWeight: "800", color: colour.text, marginBottom: 12 }}>Twice a year, you check payroll with SARS</Text>
            {summaries.map((s) => {
              const sent = recons.find((r) => r.kind === s.period.kind);
              const entered = s.rows.filter((r) => r.entered).length;
              const paid = s.rows.filter((r) => r.paidOn).length;
              return (
                <Card key={s.period.kind}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>{s.period.kind === "interim" ? "Mid-year check" : "Year-end check"}</Text>
                      <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 2 }}>{s.period.label}</Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={{ fontSize: 13.5, fontWeight: "800", color: sent ? colour.statusGood : colour.statusDue }}>
                        {sent ? "Sent" : `Due ${s.period.due.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}`}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
                        {sent
                          ? shortDay(sent.sent_on)
                          : s.period.opens
                            ? `Opens ${fmtShortDate(s.period.opens)}`
                            : "SARS confirms when it opens"}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 13.5, color: colour.text, marginTop: 10 }}>
                    {entered} of {s.rows.length} months entered · {paid} marked as paid
                  </Text>
                  <TouchableOpacity onPress={() => setSending(s.period)} hitSlop={8} style={{ marginTop: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>{sent ? "Change the date sent" : "Mark as sent"}</Text>
                  </TouchableOpacity>
                </Card>
              );
            })}

            {[
              "Match each EMP201 to what you paid SARS",
              "Give each staff member their IRP5",
              "Submit the EMP501 on eFiling or e@syFile",
            ].map((step, i) => (
              <View key={step} style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colour.primary, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: colour.white }}>{i + 1}</Text>
                </View>
                <Text style={{ flex: 1, fontSize: 14.5, color: colour.text }}>{step}</Text>
              </View>
            ))}
            <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginTop: 4 }}>
              The mid-year check covers March to August and is due by 31 October. The year-end check covers March to February and is due by 31 May, when staff get their IRP5s.
            </Text>

            <SourceLine source={EMP501_SOURCE} checked={PAYROLL_CHECKED} />
            <PrimaryButton label="Get my EMP501 summary" onPress={() => setSummarySheet(true)} />
            <SecondaryButton label="Staff tax certificates (IRP5)" onPress={() => router.push(`/staff-certificates?year=${endYear}` as any)} />
          </>
        )}
      </ScrollView>

      <Sheet
        visible={summarySheet}
        title="Get my EMP501 summary"
        sub="Each month's PAYE, SDL and UIF and what you paid, in the order of the EMP501."
        onClose={() => setSummarySheet(false)}
      >
        {summaries.map((s) => (
          <View key={s.period.kind} style={{ marginBottom: space.md }}>
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.text, marginBottom: 6 }}>
              {s.period.kind === "interim" ? "Mid-year check" : "Year-end check"} · {s.period.label}
            </Text>
            <OptionRow option={{ value: "pdf", title: "PDF", sub: "Set out like the EMP501, with the same field names" }} selected={false} onPress={() => !busy && shareSummary(s.period.kind, "pdf")} />
            <OptionRow option={{ value: "csv", title: "CSV (spreadsheet)", sub: "The same labels, for Excel or Google Sheets" }} selected={false} onPress={() => !busy && shareSummary(s.period.kind, "csv")} />
          </View>
        ))}
      </Sheet>
    </SafeAreaView>
  );
}

function Tabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const opts: { v: Tab; label: string }[] = [
    { v: "monthly", label: "Monthly (EMP201)" },
    { v: "year-end", label: "Year-end (EMP501)" },
  ];
  return (
    <View style={{ flexDirection: "row", gap: space.sm, marginBottom: space.lg }}>
      {opts.map((o) => {
        const on = o.v === value;
        return (
          <TouchableOpacity
            key={o.v}
            onPress={() => onChange(o.v)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{
              flex: 1, height: 38, borderRadius: radius.pill, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? colour.primary : "transparent", borderWidth: 1.5, borderColor: on ? colour.primary : colour.border,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: on ? colour.textOnPrimary : colour.textSecondary }}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Monthly({
  ym, setYm, saved, salaries, person, costLabel, onEti, onEdit, onMark, onFigures, busy,
}: {
  ym: YearMonth;
  setYm: (f: (y: YearMonth) => YearMonth) => void;
  saved: PayrollMonthRow | null;
  salaries: number | null;
  person: boolean;
  costLabel: string;
  onEti: () => void;
  onEdit: () => void;
  onMark: () => void;
  onFigures: () => void;
  busy: boolean;
}) {
  const due = emp201Due(ym);
  const latest = emp201MonthFor();
  const atLatest = ym.year * 12 + ym.month >= latest.year * 12 + latest.month;
  const name = monthName(ym.month);

  const switcher = (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md }}>
      <TouchableOpacity onPress={() => setYm((y) => ymShift(y, -1))} hitSlop={12} accessibilityLabel="Previous month" style={{ padding: space.sm }}>
        <IconSymbol name="chevron.left" size={20} color={colour.primary} />
      </TouchableOpacity>
      <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{ymLabel(ym)}</Text>
      <TouchableOpacity
        onPress={() => setYm((y) => ymShift(y, 1))}
        disabled={atLatest}
        hitSlop={12}
        accessibilityLabel="Next month"
        style={{ padding: space.sm, opacity: atLatest ? 0.3 : 1 }}
      >
        <IconSymbol name="chevron.right" size={20} color={colour.primary} />
      </TouchableOpacity>
    </View>
  );

  if (!saved) {
    return (
      <>
        {switcher}
        <Card>
          <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>No payroll for {name} yet</Text>
          <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, lineHeight: 20 }}>
            {person
              ? `Add each staff member's gross pay for ${name}. Leave yourself out: as a sole proprietor you aren't on your own payroll.`
              : `Add each person's gross pay for ${name}, including any salary the company pays you as a director.`}{" "}We work out the PAYE, UIF and SDL for the EMP201, due {fmtShortDate(due)}.
          </Text>
          {salaries != null && salaries > 0 && (
            <Text style={{ fontSize: 13.5, color: colour.text, marginTop: 8, lineHeight: 19 }}>
              {person
                ? `Your ${costLabel} expenses for ${name} add up to ${randCents(salaries)}. The payroll adds its own ${costLabel} expense, so delete these if they're the same pay.`
                : `Your ${costLabel} expenses for ${name} add up to ${randCents(salaries)}. Once you add the payroll, company tax uses it for ${name} instead of these expenses.`}
            </Text>
          )}
        </Card>
        <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19 }}>
          {person
            ? "Only needed if you employ staff. An employer sends SARS an EMP201 every month, by the 7th."
            : "Only needed if the company pays salaries. A company with staff sends SARS an EMP201 every month, by the 7th."}
        </Text>
        <SourceLine source={PAYROLL_SOURCE} checked={PAYROLL_CHECKED} />
        <PrimaryButton label={`Add the ${name} payroll`} onPress={onEdit} />
      </>
    );
  }

  const t = emp201Totals(ym, saved, { calculated: saved.eti_calculated, broughtForward: saved.eti_brought_forward });
  const estimate = !saved.paye_from_payroll;
  const hasSalaryExpenses = salaries != null && salaries > 0;

  return (
    <>
      {switcher}
      <View style={{ backgroundColor: colour.heroEmployerBg, borderRadius: 26, padding: 20, marginBottom: space.md }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2, flex: 1 }}>EMP201 for {name}, due {fmtShortDate(due)}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.gold }}>{estimate ? "Estimate" : "From your payroll"}</Text>
        </View>
        <Text style={{ fontSize: 34, fontWeight: "800", color: colour.onNoir, marginTop: 6, letterSpacing: -0.5 }}>{rand(t.totalPayable)}</Text>
        <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
          From the {name} payroll of {rand(saved.gross_pay)} for {saved.staff_count} staff.
        </Text>
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: saved.paid_on ? colour.gold : colour.onNoir2, marginTop: 8 }}>
          {saved.paid_on ? `Paid ${shortDay(saved.paid_on)}` : "Not marked as paid"}
        </Text>
      </View>

      <Card style={{ paddingVertical: 4 }}>
        <Line label="PAYE (tax from salaries)" value={randCents(t.payeLiability)} />
        <Line label="UIF (1% from staff, 1% from you)" value={randCents(t.uifLiability)} />
        <Line label="SDL (1% of payroll)" value={randCents(t.sdlLiability)} />
        {t.etiUtilised > 0 && <Line label="Young staff incentive (ETI)" value={`-${randCents(t.etiUtilised)}`} />}
        <Line label="Total to pay SARS" value={randCents(t.totalPayable)} strong last />
      </Card>

      <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20 }}>
        {saved.sdl > 0
          ? `SDL applies because ${person ? "you pay" : "the company pays"} more than ${rand(SDL_THRESHOLD)} a year in salaries.`
          : `No SDL: ${person ? "you pay" : "the company pays"} ${rand(SDL_THRESHOLD)} a year or less in salaries.`}
        {estimate
          ? ` PAYE is worked out from the SARS tax tables for each person's pay. It doesn't include medical aid credits, retirement fund contributions or the extra rebate for staff aged 65 or older.`
          : " PAYE is the amount you typed from your payroll."}
        {t.etiCarryForward > 0 ? ` ${randCents(t.etiCarryForward)} of young staff incentive carries forward to next month.` : ""}
        {" "}Check the figures against your payslips before you submit on eFiling.
      </Text>
      <Text style={{ fontSize: 13.5, color: colour.text, lineHeight: 20, marginTop: 8 }}>
        {person
          ? `Your tax return counts this payroll as a ${costLabel} expense of ${randCents(staffCostFor(saved).amount)} for ${name}: the pay, any medical aid or pension you pay for staff, and your share of UIF and the SDL.`
          : `Company tax uses this payroll for ${name}: ${rand(saved.gross_pay)} in salaries, plus any medical aid or pension the company pays for staff and its share of UIF and the SDL.`}
        {hasSalaryExpenses
          ? person
            ? ` You also have other ${costLabel} expenses of ${randCents(salaries!)} for ${name}. If they're the same pay, delete them so it isn't counted twice.`
            : ` Your ${costLabel} expenses for ${name} (${randCents(salaries!)}) aren't counted again.`
          : ""}
      </Text>

      <SourceLine source={EMP201_SOURCE} checked={PAYROLL_CHECKED} />
      <PrimaryButton label={busy ? "Making the worksheet..." : "Get my EMP201 figures"} disabled={busy} onPress={onFigures} />
      <SecondaryButton label={saved.paid_on ? "Change the payment" : "Mark as paid"} onPress={onMark} />
      <SecondaryButton label="Change the payroll" onPress={onEdit} />
      {person && <SecondaryButton label="Young staff incentive" onPress={onEti} />}
    </>
  );
}

function Line({ label, value, strong, last }: { label: string; value: string; strong?: boolean; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 11, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14.5, color: strong ? colour.text : colour.textSub, fontWeight: strong ? "800" : "400" }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: strong ? "800" : "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

function EditPayroll({
  ym, start, copiedFrom, etiCalculated, etiBroughtForward, person, onBack, onSave,
}: {
  person: boolean;
  ym: YearMonth;
  start: PayrollMonthRow | null;
  copiedFrom: PayrollMonthRow | null;
  etiCalculated: number;
  etiBroughtForward: number;
  onBack: () => void;
  onSave: (lines: number[], names: string[], parts: (PayLineParts | null)[], payeOverride: number | null) => Promise<void>;
}) {
  // Each person's pay details as typed. Copied months keep only what repeats
  // (travel allowance, benefits, pension, annuity, medical aid), not a bonus,
  // commission or overtime.
  const [parts, setParts] = useState<Partial<Record<PartKey | "medicalMembers" | "ageGroup", string>>[]>(() =>
    start?.pay_lines.length
      ? start.pay_lines.map((_, i) => {
          const p = start.pay_line_parts?.[i] ?? {};
          const out: Partial<Record<PartKey | "medicalMembers" | "ageGroup", string>> = {};
          if (p.medicalMembers) out.medicalMembers = String(p.medicalMembers);
          if (p.ageGroup) out.ageGroup = String(p.ageGroup);
          for (const { key } of PART_FIELDS) {
            if (copiedFrom && (key === "bonus" || key === "commission" || key === "overtime")) continue;
            if (p[key]) out[key] = String(p[key]);
          }
          return out;
        })
      : [{}],
  );
  const [detailsOpen, setDetailsOpen] = useState<number | null>(null);
  // SA ID numbers saved on the staff certificates screen give each person's
  // age group for the tax year, so it isn't asked for them.
  const employer = usePayrollEmployer();
  const [idByName, setIdByName] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!employer) return;
    payrollService
      .people(employer.key)
      .then((ps) => setIdByName(Object.fromEntries(ps.filter((x) => x.id_number).map((x) => [personKey(x.full_name), x.id_number!]))))
      .catch(() => {});
  }, [employer]);
  const payeYear = payeYearOf(ym);
  const idAge = (i: number) => ageGroupFromId(idByName[personKey(names[i] ?? "")], payeYear);
  const [lines, setLines] = useState<string[]>(() => (start?.pay_lines.length ? start.pay_lines.map((n) => String(n)) : [""]));
  const [names, setNames] = useState<string[]>(() => (start?.pay_lines.length ? start.pay_lines.map((_, i) => start.pay_line_names?.[i] ?? "") : [""]));
  const [paye, setPaye] = useState(start?.paye_from_payroll && !copiedFrom ? String(start.paye) : "");
  const [saving, setSaving] = useState(false);
  const amounts = lines.map((l) => Number(l));
  const keys = names.map((n) => n.trim().toLowerCase().replace(/\s+/g, " "));
  const duplicate = keys.findIndex((k, i) => k !== "" && keys.indexOf(k) !== i);
  const parsed = parts.map((p, i) => {
    const fromId = idAge(i);
    const age = fromId === null ? p.ageGroup : fromId ? String(fromId) : "";
    return cleanParts(Object.fromEntries(Object.entries({ ...p, ageGroup: age }).map(([k, x]) => [k, Number(x)])));
  });
  const membersBad = (x: string | undefined) => !!x && !(Number.isInteger(Number(x)) && Number(x) >= 1 && Number(x) <= MAX_MEDICAL_MEMBERS);
  const partsBad = parts.map(
    (p) =>
      Object.entries(p).some(([k, x]) => k !== "medicalMembers" && k !== "ageGroup" && x !== "" && x != null && !l2ok(Number(x))) ||
      membersBad(p.medicalMembers),
  );
  const overGross = amounts.map((n, i) => !partsFit(n, parsed[i]));
  const valid = amounts.every((n) => l2ok(n)) && amounts.some((n) => n > 0) && duplicate < 0 && !partsBad.some(Boolean) && !overGross.some(Boolean);
  const payeValue = paye.trim() === "" ? null : Number(paye);
  const payeOk = payeValue == null || (Number.isFinite(payeValue) && payeValue >= 0 && payeValue <= 9_999_999_999.99);
  const f = payrollFigures(ym, amounts, payeOk ? payeValue : null, parsed);
  const t = emp201Totals(ym, f, { calculated: etiCalculated, broughtForward: etiBroughtForward });
  const name = monthName(ym.month);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={`${name} payroll`} subtitle={String(ym.year)} showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.md }}>
          Each person's name and gross pay for {name}, before anything is taken off.{person ? " Leave yourself out." : " Include any salary the company pays you as a director."} The names let us work out each person's tax certificate at year end.
          {copiedFrom ? ` Filled in from ${monthName(Number(copiedFrom.month.slice(5, 7)))}. Change anything that's different.` : ""}
        </Text>
        {lines.map((l, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <TextField
                label={`Person ${i + 1}: full name`}
                value={names[i] ?? ""}
                onChange={(v) => setNames((ns) => ns.map((x, j) => (j === i ? v.slice(0, 80) : x)))}
                placeholder="As on their ID"
                error={duplicate === i ? "This name is already on the list" : null}
              />
              <TextField
                label="Gross pay"
                value={l}
                onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? v.replace(/[^0-9.]/g, "") : x)))}
                keyboardType="decimal-pad"
                placeholder="0"
                error={l && !l2ok(Number(l)) ? "Enter an amount up to R9 999 999.99" : null}
              />
              <TouchableOpacity
                onPress={() => setDetailsOpen((o) => (o === i ? null : i))}
                accessibilityRole="button"
                hitSlop={8}
                style={{ marginBottom: space.md }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>
                  {detailsOpen === i ? "Hide pay details" : parsed[i] ? "Pay details added: change" : "Add pay details (bonus, allowance, benefits, pension)"}
                </Text>
              </TouchableOpacity>
              {detailsOpen === i && (
                <View style={{ marginBottom: space.md }}>
                  <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
                    Part of the gross pay above, if any:
                  </Text>
                  {PART_FIELDS.map((fld, k) => (
                    <View key={fld.key}>
                      {k > 0 && PART_FIELDS[k - 1].group !== fld.group && (
                        <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
                          {fld.group === "benefit" ? "On top of their pay, if any:" : "Taken off their pay, if any:"}
                        </Text>
                      )}
                      <TextField
                        label={fld.label}
                        value={parts[i]?.[fld.key] ?? ""}
                        onChange={(v) => setParts((ps) => ps.map((x, j) => (j === i ? { ...x, [fld.key]: v.replace(/[^0-9.]/g, "") } : x)))}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        error={(() => {
                          const raw = parts[i]?.[fld.key];
                          return raw && !l2ok(Number(raw)) ? "Enter an amount up to R9 999 999.99" : null;
                        })()}
                      />
                    </View>
                  ))}
                  {(Number(parts[i]?.medical) > 0 || Number(parts[i]?.employerMedical) > 0) && (
                    <TextField
                      label="People on their medical aid, them included"
                      hint="For the medical aid tax credit that lowers their PAYE."
                      value={parts[i]?.medicalMembers ?? ""}
                      onChange={(v) => setParts((ps) => ps.map((x, j) => (j === i ? { ...x, medicalMembers: v.replace(/[^0-9]/g, "").slice(0, 2) } : x)))}
                      keyboardType="number-pad"
                      placeholder="1"
                      error={membersBad(parts[i]?.medicalMembers) ? `Enter a number from 1 to ${MAX_MEDICAL_MEMBERS}` : null}
                    />
                  )}
                  <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
                    {idAge(i) === null ? `Their age by the end of February ${Number(payeYear.slice(0, 4)) + 1}:` : "Their age, from their ID number:"}
                  </Text>
                  {idAge(i) === null ? (
                    <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md }}>
                      {([["", "Under 65"], ["65", "65 to 74"], ["75", "75 or older"]] as const).map(([val, label]) => {
                        const on = (parts[i]?.ageGroup ?? "") === val;
                        return (
                          <TouchableOpacity
                            key={label}
                            onPress={() => setParts((ps) => ps.map((x, j) => (j === i ? { ...x, ageGroup: val } : x)))}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            style={{
                              flex: 1, height: 40, borderRadius: radius.pill, borderWidth: 1.5, alignItems: "center", justifyContent: "center",
                              borderColor: on ? colour.text : colour.borderLight, backgroundColor: on ? colour.text : colour.white,
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: on ? colour.white : colour.textSub }}>{label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : (
                    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text, marginBottom: space.md }}>
                      {idAge(i) === 75 ? "75 or older" : idAge(i) === 65 ? "65 to 74" : "Under 65"}
                    </Text>
                  )}
                  {overGross[i] && (
                    <Text style={{ fontSize: 13, color: colour.danger, lineHeight: 19 }}>
                      Bonus, commission, overtime and travel allowance are part of the gross pay, so together they can't be more than it.
                    </Text>
                  )}
                </View>
              )}
            </View>
            {lines.length > 1 && (
              <TouchableOpacity
                onPress={() => {
                  setLines((ls) => ls.filter((_, j) => j !== i));
                  setNames((ns) => ns.filter((_, j) => j !== i));
                  setParts((ps) => ps.filter((_, j) => j !== i));
                  setDetailsOpen(null);
                }}
                accessibilityLabel={`Remove person ${i + 1}`}
                hitSlop={8}
                style={{ height: 50, justifyContent: "center", marginBottom: space.md }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: colour.danger }}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
        {lines.length < MAX_PAY_LINES && (
          <TouchableOpacity
            onPress={() => {
              setLines((ls) => [...ls, ""]);
              setNames((ns) => [...ns, ""]);
              setParts((ps) => [...ps, {}]);
            }}
            hitSlop={8}
            style={{ marginBottom: space.lg }}
          >
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.primary }}>Add another person</Text>
          </TouchableOpacity>
        )}

        <TextField
          label="PAYE from your payroll (optional)"
          hint="Leave this empty and we'll estimate PAYE from the SARS tax tables. It uses each person's pay details, age, medical aid and donations."
          value={paye}
          onChange={(v) => setPaye(v.replace(/[^0-9.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="Estimate"
          error={payeOk ? null : "Enter an amount, or leave it empty"}
        />

        {valid && payeOk && (
          <Card style={{ paddingVertical: 4 }}>
            <Line label={`PAYE${f.payeFromPayroll ? "" : " (estimate)"}`} value={randCents(f.paye)} />
            <Line label="UIF" value={randCents(f.uif)} />
            <Line label="SDL" value={randCents(f.sdl)} />
            {t.etiUtilised > 0 && <Line label="Young staff incentive (ETI)" value={`-${randCents(t.etiUtilised)}`} />}
            <Line label="Total to pay SARS" value={randCents(t.totalPayable)} strong last />
          </Card>
        )}
        {f.tablesYear !== f.payeYear && (
          <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.md }}>
            The {f.payeYear} tax tables aren't in MyExpense yet, so PAYE uses the {f.tablesYear} tables. Type the PAYE from your payroll to be exact.
          </Text>
        )}

        <PrimaryButton
          label={saving ? "Saving..." : "Save"}
          disabled={!valid || !payeOk || saving}
          onPress={async () => {
            setSaving(true);
            try {
              const kept = amounts.map((n, i) => ({ n, name: names[i] ?? "", p: parsed[i] })).filter((x) => x.n > 0);
              await onSave(kept.map((x) => x.n), kept.map((x) => x.name), kept.map((x) => x.p), payeValue);
            } catch {
              showNotice({ title: "Couldn't save the payroll", message: "Please check your internet connection and try again." });
            } finally {
              setSaving(false);
            }
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const l2ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= 9_999_999.99;

function MarkPaid({
  title, suggested, existing, onBack, onSave,
}: {
  title: string;
  suggested: number;
  existing: PayrollMonthRow;
  onBack: () => void;
  onSave: (v: { amount: number; paidOn: string; reference: string | null }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(Math.round(suggested * 100) / 100 || ""));
  const [paidOn, setPaidOn] = useState(existing.paid_on ?? localISODate(new Date()));
  const [reference, setReference] = useState(existing.payment_reference ?? "");
  const [saving, setSaving] = useState(false);
  const value = Number(amount);
  const ok = Number.isFinite(value) && value >= 0 && value <= 9_999_999_999.99 && amount.trim() !== "";

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Mark as paid" subtitle={title} showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <TextField label="Amount paid" value={amount} onChange={(t) => setAmount(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
        <DateRow label="Date paid" value={paidOn} onChange={setPaidOn} />
        <View style={{ height: space.md }} />
        <TextField
          label="Payment reference number (PRN)"
          hint="On the EMP201 SARS issues on eFiling."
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
              await onSave({ amount: value, paidOn, reference: reference || null });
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

function MarkSent({
  period, sentOn, onBack, onSave, onClear,
}: {
  period: Emp501Period;
  sentOn: string | null;
  onBack: () => void;
  onSave: (date: string) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const [date, setDate] = useState(sentOn ?? localISODate(new Date()));
  const [saving, setSaving] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setSaving(true);
    try {
      await f();
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title="Mark as sent"
        subtitle={`${period.kind === "interim" ? "Mid-year check" : "Year-end check"} · ${period.label}`}
        showBack
        onBack={onBack}
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <DateRow label="Date you sent the EMP501" value={date} onChange={setDate} />
        <View style={{ height: space.lg }} />
        <PrimaryButton label={saving ? "Saving..." : "Save"} disabled={saving} onPress={() => run(() => onSave(date))} />
        {sentOn && <SecondaryButton label="It wasn't sent" onPress={() => run(onClear)} />}
      </ScrollView>
    </SafeAreaView>
  );
}
