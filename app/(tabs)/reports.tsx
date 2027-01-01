import { IconSymbol } from "@/components/ui/icon-symbol";
import { MXHeader } from "@/components/MXHeader";
import { expenseService } from "@/services/expenseService";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { withLogbookShare } from "@/lib/vehicleClaim";
import { incomeService } from "@/services/incomeService";
import { mileageService, missingLogbookFields } from "@/services/mileageService";
import { logbookBusinessUse, useVehicleStore } from "@/stores/vehicleStore";
import { claimsVehicleCostsAsBusiness } from "@/lib/workType";
import { claimableInputVat, incomeExVat, incomeVat } from "@/lib/vat";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { EmployeeTaxPack } from "@/components/EmployeeTaxPack";
import { isEnabled } from "@/lib/featureFlags";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { effectiveEarningType } from "@/lib/roles";
import { useExpenseStore } from "@/stores/expenseStore";
import type { TaxLiabilityEstimate } from "@/types/database";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import { useAppForeground } from "@/hooks/use-app-foreground";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { nextNonProvisionalDeadline } from "@/lib/sarsDates";
import { companyTaxFor } from "@/lib/companyFigures";
import { companyYearForLabel } from "@/lib/companyYear";
import { assetService } from "@/services/assetService";
import { companyTaxService } from "@/services/companyTaxService";
import { payrollService } from "@/services/payrollService";
import { emp201Due, emp201MonthFor, emp201Totals, monthName, ymIso } from "@/lib/payroll";
import {
  FigureRow, OverviewCard, PeriodTabs, ReportList, StackedBarChart, TaxStrip, YearPill,
  last12Months, trend, usePeriodSlice, type MonthRow, type ReportRow,
} from "@/components/ReportsUi";
import { SBC_LINE } from "@/components/CompanyHome";
import { rands } from "@/lib/employeeTaxPack";
import { isInRange, nextVatReturn, vatPeriodLabel } from "@/lib/vatPeriod";
import type { Company } from "@/services/companyService";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";

type Period = "1M" | "3M" | "6M" | "YTD" | "FY";
const PERIODS: Period[] = ["1M", "3M", "6M", "YTD", "FY"];

const TAX_TOOLS_LINKS: { icon: string; label: string; sub: string; route: string }[] = [
  { icon: "checkmark",       label: "Tax summary",        sub: "Year-to-date breakdown",     route: "/tax-summary"        },
  { icon: "calendar",        label: "Provisional tax",    sub: "IRP6 deadlines & estimate",   route: "/provisional-tax"    },
  { icon: "list.bullet",     label: "Category breakdown", sub: "Where your money goes",       route: "/category-breakdown" },
];

const TRANSACTIONS_LINKS: { icon: string; label: string; sub: string; route: string }[] = [
  { icon: "list.bullet",             label: "Expense history", sub: "Full expense list", route: "/expense-history" },
  { icon: "dollarsign.circle.fill",  label: "Income history",  sub: "Full income list",  route: "/income-history"  },
  { icon: "square.and.arrow.up",     label: "Export expenses", sub: "Spreadsheet by dates and category", route: "/export-expenses" },
];

function LinkGroup({
  links,
  onPress,
}: {
  links: { icon: string; label: string; sub: string; route: string }[];
  onPress: (route: string) => void;
}) {
  return (
    <View style={{
      backgroundColor: colour.white,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colour.borderLight,
      overflow: "hidden",
      marginBottom: 14,
    }}>
      {links.map((r, i) => (
        <TouchableOpacity
          key={r.label}
          onPress={() => onPress(r.route)}
          activeOpacity={0.7}
          style={{
            flexDirection: "row", alignItems: "center",
            padding: 13, paddingHorizontal: 14,
            borderBottomWidth: i < links.length - 1 ? 1 : 0,
            borderBottomColor: colour.borderLight,
          }}
        >
          <View style={{
            width: 32, height: 32, borderRadius: 10,
            backgroundColor: "transparent",
            alignItems: "center", justifyContent: "center", marginRight: 12,
          }}>
            <IconSymbol name={r.icon as any} size={14} color={colour.accentDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text }}>{r.label}</Text>
            <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 1 }}>{r.sub}</Text>
          </View>
          <IconSymbol name="chevron.right" size={13} color={colour.textSub} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{
      fontSize: 11, color: colour.textSub,
      letterSpacing: 0.8, marginBottom: 10, marginLeft: 2, fontWeight: "600",
    }}>
      {children}
    </Text>
  );
}

const fmtSignedAmount = (n: number) =>
  `R ${Math.abs(n).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

const fmtAmount = (n: number) =>
  `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

const fmtShort = (n: number) => {
  if (n >= 1_000_000) return `R ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `R ${(n / 1_000).toFixed(0)}k`;
  return `R ${n.toFixed(0)}`;
};

// Days to the NEXT real SARS non-provisional deadline — independent of
// which tax year is selected in the picker. Previously derived from the
// selected activeTaxYear's own end year, so viewing the still-open current
// tax year showed a deadline over a year away instead of the one that's
// actually imminent right now for whichever year is in its filing window.
function getDaysToDeadline(): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const deadline = nextNonProvisionalDeadline(today);
  return Math.ceil((deadline.getTime() - today.getTime()) / 86400000);
}


// Phase 2 (B8): an employee's Reports tab is their tax pack. Everyone else,
// and every build without phase2_employee, gets the report below unchanged.
export default function ReportsTab() {
  const earningType = useAuthStore((s) => s.earningType);
  const side = useSideRole();
  const company = useActiveCompany();
  const employeePack =
    isEnabled("phase2_employee") && side === "employee";
  if (employeePack) return <EmployeeTaxPack />;
  // An employer with a company open sees only the company's reports; their
  // personal profile (switched to on Home) keeps the report below.
  if (company && effectiveEarningType(earningType) === "employer") return <CompanyReports company={company} />;
  return <ReportsTabScreen />;
}

// Phase 2, company Reports: the freelancer Reports layout, with the
// company's figures. Overview of income and expenses, profit, the company tax
// estimate with VAT owed, then the reports that apply to a company, such as
// dividends tax and the ITR14 pack (C8).
// The year's figures are the company's own financial year, the same sums as
// company Home and provisional tax (lib/companyFigures.ts).
function CompanyReports({ company }: { company: Company }) {
  const router = useRouter();
  const { user } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [fig, setFig] = useState<{ income: number; deductions: number; receipts: number; allowances: number; capitalGain?: number; turnoverCapital?: number; financialGain?: number } | null>(null);
  const [vat, setVat] = useState<{ label: string; owed: number; due: Date } | null>(null);
  // The EMP201 due next (C16): its total once the month's payroll is saved.
  const [payroll, setPayroll] = useState<{ month: string; total: number | null; paid: boolean; due: Date; any: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const vatRegistered = !!company.vat_number;
  const vatCategory = company.vat_category;

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const vatLoad = async () => {
        if (!vatRegistered || !vatCategory) return null;
        // Same sums as the VAT screen (C12), for the period whose return is due next.
        const next = nextVatReturn(vatCategory);
        const [income, expenses] = await Promise.all([
          incomeService.getIncome(user.id),
          expenseService.getExpensesInRange(user.id, next.period.start, next.period.end),
        ]);
        const output = income.filter((i) => isInRange(i.date, next.period)).reduce((s, i) => s + incomeVat(i), 0);
        const input = expenses.reduce((s, e) => s + claimableInputVat(e), 0);
        return { label: vatPeriodLabel(next.period), owed: output - input, due: next.due };
      };
      const year = companyYearForLabel(company.year_end_month, activeTaxYear);
      const [t, allowances, allIncome, allExpenses, v, pm] = await Promise.all([
        companyTaxService.yearTotals(user.id, company, year),
        assetService.allowancesForYear(company, year).catch(() => 0),
        incomeService.getIncome(user.id),
        expenseService.getAllExpenses(user.id),
        vatLoad(),
        payrollService.months(company.id).catch(() => []),
      ]);
      const ym = emp201MonthFor();
      const row = pm.find((m) => m.month === ymIso(ym));
      setPayroll({
        month: monthName(ym.month),
        total: row ? emp201Totals(ym, row, { calculated: row.eti_calculated, broughtForward: row.eti_brought_forward }).totalPayable : null,
        paid: !!row?.paid_on,
        due: emp201Due(ym),
        any: pm.length > 0,
      });
      setFig({ income: t.income, deductions: t.deductions, receipts: t.receipts, allowances, capitalGain: t.capitalGain, turnoverCapital: t.turnoverCapital, financialGain: t.financialGain });
      // Income without VAT; a VAT vendor's expenses without the VAT it claims back.
      setMonths(last12Months((m) => ({
        income: allIncome.filter((i) => i.date.startsWith(m)).reduce((s, i) => s + incomeExVat(i), 0),
        expense: allExpenses
          .filter((e) => e.expense_date.startsWith(m))
          .reduce((s, e) => s + Number(e.amount) - (vatRegistered ? claimableInputVat(e) : 0), 0),
      })));
      setVat(v);
    } catch {
      // Keep what's on screen; pull down to try again.
    } finally {
      setRefreshing(false);
    }
  }, [user, activeTaxYear, vatRegistered, vatCategory, company]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const p = usePeriodSlice(months, activeTaxYear);
  const sum = (rows: MonthRow[], k: "income" | "expense") => rows.reduce((s, m) => s + m[k], 0);
  const pInc = sum(p.slice, "income");
  const pExp = sum(p.slice, "expense");
  const prevInc = sum(p.prev, "income");
  const prevExp = sum(p.prev, "expense");
  const arrow = (t: number | null) => (t == null ? undefined : `${t >= 0 ? "▲" : "▼"} ${Math.abs(t)}%`);
  const tInc = trend(pInc, prevInc);
  const tExp = trend(pExp, prevExp);
  const tProfit = trend(pInc - pExp, prevInc - prevExp);

  // Same sums as the company Home (C2).
  const ct = fig ? companyTaxFor(fig, company, fig.allowances, companyYearForLabel(company.year_end_month, activeTaxYear).endIso) : null;
  const sbc = ct?.sbc ?? null;
  const loss = company.assessed_loss ?? 0;
  const tax = ct ? ct.tax : null;
  const dueDay = (d: Date) => d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
  const go = (route: string) => () => router.push(route as any);

  const rows: ReportRow[] = [];
  if (vatRegistered) {
    rows.push({
      icon: "percent", tone: "primary", title: "VAT summary",
      sub: vat ? `VAT201, ${vat.label}` : "Pick your VAT months",
      aside: vat ? `${vat.owed >= 0 ? rands(vat.owed) : `${rands(-vat.owed)} back`}\ndue ${dueDay(vat.due)}` : undefined,
      asideTone: vat && vat.owed < 0 ? "good" : "due",
      onPress: go("/vat-summary"),
    });
  }
  if (sbc) {
    rows.push({
      icon: "building.2.fill", tone: "teal", title: "Small business corporation", sub: "Lower tax rates",
      aside: SBC_LINE[sbc.status],
      asideTone: sbc.status === "may_qualify" ? "good" : "muted",
      onPress: go("/sbc-check"),
    });
  }
  rows.push(
    { icon: "doc.text.fill", tone: "teal", title: "Company tax pack", sub: company.turnover_tax_registered ? "ITR14 worksheet, if you need one" : "ITR14 worksheet, PDF or spreadsheet", onPress: go("/itr14-pack") },
    { icon: "calendar", tone: "primary", title: company.turnover_tax_registered ? "Turnover tax payments" : "Provisional tax", sub: company.turnover_tax_registered ? "TT02, paid twice a year" : "IRP6, paid twice a year", aside: tax != null ? rands(tax) : undefined, asideTone: "muted", onPress: go("/company-provisional-tax") },
    { icon: "percent", tone: "primary", title: "Tax breaks to check", sub: "Turnover tax, zones, donations and more", onPress: go("/government-concessions") },
    { icon: "briefcase.fill", tone: "teal", title: "Things you own", sub: "What the company claims on them", aside: fig && fig.allowances > 0 ? rands(fig.allowances) : undefined, asideTone: "good", onPress: go("/assets") },
    {
      icon: "person.2.fill", tone: "primary", title: "Payroll returns", sub: "EMP201 each month, EMP501 twice a year",
      aside: !payroll || (!payroll.any && (!company.staff_band || company.staff_band === "just_me"))
        ? undefined
        : payroll.total == null
          ? `Add ${payroll.month}`
          : payroll.paid ? `${payroll.month} paid` : `${rands(payroll.total)}\ndue ${dueDay(payroll.due)}`,
      asideTone: payroll?.paid ? "good" : "due",
      onPress: go("/payroll"),
    },
    { icon: "dollarsign.circle.fill", tone: "gold", title: "Dividends", sub: "Dividends tax and the DTR01", onPress: go("/dividends") },
    ...(isEnabled("phase2_breaks")
      ? [{ icon: "arrow.left.arrow.right" as const, tone: "primary" as const, title: "Loans with owners", sub: "Money lent to or by the company", onPress: go("/owner-loans") }]
      : []),
    { icon: "calendar", tone: "teal", title: "SARS dates", sub: "Only the dates for this company", onPress: go("/sars-dates") },
    { icon: "dollarsign.circle.fill", tone: "gold", title: "Income", sub: "Money the company earned", onPress: go("/income-history") },
    { icon: "list.bullet", tone: "primary", title: "Expenses", sub: "Every expense, with its category", onPress: go("/expense-history") },
    { icon: "doc.zipper", tone: "teal", title: "Receipt photos", sub: "Download them all", onPress: go("/export-receipts") },
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Reports" subtitle={company.name} right={<YearPill taxYear={activeTaxYear} onPress={go("/tax-year-selector")} />} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colour.primary} colors={[colour.primary]} />
        }
      >
        {!fig || !sbc || tax == null ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : (
          <>
            {p.slice.some((m) => m.income > 0 || m.expense > 0) && (
              <OverviewCard
                title={p.title}
                value={pInc - pExp < 0 ? `-${rands(pExp - pInc)}` : rands(pInc - pExp)}
                sub={`Profit before tax · ${p.range}`}
                legend={[{ colour: colour.primary, label: "Income" }, { colour: colour.gold, label: "Expenses" }]}
                data={p.chart}
                expenseColour={colour.gold}
              />
            )}
            <PeriodTabs value={p.period} onChange={p.setPeriod} />
            <FigureRow
              cards={[
                { label: "Income", value: fmtShort(pInc), note: arrow(tInc), noteTone: tInc != null && tInc >= 0 ? "good" : "due", onPress: go("/income-history") },
                { label: "Expenses", value: fmtShort(pExp), note: arrow(tExp), noteTone: tExp != null && tExp <= 0 ? "good" : "due", onPress: go("/expense-history") },
                { label: "Profit", value: (pInc - pExp < 0 ? "-" : "") + fmtShort(Math.abs(pInc - pExp)), note: arrow(tProfit), noteTone: tProfit != null && tProfit >= 0 ? "good" : "due" },
              ]}
            />
            <TaxStrip
              kicker={`Company tax · ${activeTaxYear}`}
              amount={rands(tax)}
              note={!ct ? "" : loss > 0 && !ct.onTurnoverTax ? `${ct.basis}, less last year's loss of ${rands(loss)}` : ct.basis}
              badges={[
                ...(vat ? [{ value: rands(Math.abs(vat.owed)), label: vat.owed >= 0 ? "VAT owed" : "VAT back", onPress: go("/vat-summary") }] : []),
                // C16: the EMP201 due next, once saved and until it's paid.
                payroll && payroll.total != null && !payroll.paid
                  ? { value: rands(payroll.total), label: "Payroll due", onPress: go("/payroll") }
                  : { value: String(fig.receipts), label: "Receipts" },
              ]}
              onPress={go("/company-provisional-tax")}
            />
            <ReportList rows={rows} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ReportsTabScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // F3: on turnover tax this year, "Tax summary" opens the turnover tax summary.
  const [onTurnover, setOnTurnover] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<Period>("6M");
  const [monthlyData, setMonthlyData] = useState<MonthRow[]>([]);
  const [fyDeductions, setFyDeductions] = useState(0);
  const [receiptCount, setReceiptCount] = useState(0);
  const [totalKm, setTotalKm] = useState(0);
  const [tripCount, setTripCount] = useState(0);
  const [categoryCount, setCategoryCount] = useState(0);
  const [taxLiability, setTaxLiability] = useState<TaxLiabilityEstimate | null>(null);
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatClaimable, setVatClaimable] = useState(0);
  // Mileage logbook card. Vehicle claims come from the same expense rows as
  // every other total (actual costs × work share, plus the automatic wear &
  // tear row), so this card, the deductions strip and "SARS owes you" agree.
  const [mileage, setMileage] = useState<{
    workKm: number;
    trips: number;
    incompleteTrips: number;
    workUsePct: number | null;
    vehicleClaims: number;
    hasVehicle: boolean;
    isEmployee: boolean;
  } | null>(null);

  const isFetching = useRef(false);
  const hasLoaded = useRef(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!user) { setLoading(false); return; }
      if (isFetching.current) return;
      isFetching.current = true;
      if (!silent) setLoading(true);
      try {
        const profile = await profileService.getProfile(user.id);
        const vatRegistered = profile?.vat_registered ?? false;
        setOnTurnover(isEnabled("phase2_breaks") && onTurnoverTaxFor(profile?.turnover_tax_registered_on, activeTaxYear));
        const [expenseTotals, allExpenses, allIncome, mileageTrips, byCategory, liabilityEstimate, , logbook] =
          await Promise.all([
            expenseService.getTotals(user.id, activeTaxYear, vatRegistered),
            expenseService.getExpenses(user.id, activeTaxYear),
            incomeService.getIncome(user.id, activeTaxYear),
            mileageService.getTrips(user.id, activeTaxYear),
            expenseService.getByCategory(user.id, activeTaxYear, vatRegistered),
            // Recalculated against current deductions, same as Home, so the
            // two "SARS owes you" figures can never disagree.
            taxLiabilityService
              .refreshEstimate(user.id, activeTaxYear)
              .then((r) => r?.estimate ?? null)
              .catch(() => taxLiabilityService.getEstimate(user.id, activeTaxYear).catch(() => null)),
            useVehicleStore.getState().load(user.id, activeTaxYear, true).catch(() => {}),
            loadVehicleLogbook(user.id, activeTaxYear),
          ]);

        setFyDeductions(expenseTotals.totalDeductions);
        setReceiptCount(expenseTotals.receiptCount);
        setTotalKm(Math.round(mileageTrips.reduce((s, t) => s + Number(t.distance_km), 0)));
        setTripCount(mileageTrips.length);
        const { vehicles, readings } = useVehicleStore.getState();
        const workUse = logbookBusinessUse(mileageTrips, readings);
        setMileage({
          workKm: mileageTrips.reduce((s, t) => s + Number(t.distance_km), 0),
          trips: mileageTrips.length,
          incompleteTrips: mileageTrips.filter((t) => missingLogbookFields(t).length > 0).length,
          workUsePct: workUse ? workUse.ratio * 100 : null,
          vehicleClaims: byCategory["Vehicle Expenses"] ?? 0,
          hasVehicle: vehicles.some((v) => !v.isArchived),
          isEmployee: !claimsVehicleCostsAsBusiness(profile?.work_type),
        });
        setCategoryCount(
          Object.keys(byCategory).filter((k) => k !== "Personal / Non-deductible").length,
        );
        setTaxLiability(liabilityEstimate);
        setVatRegistered(vatRegistered);
        // Same claimable-VAT rule as app/vat-summary.tsx (lib/vat.ts): only a
        // registered vendor can claim, only the business share, never entertainment.
        setVatClaimable(
          vatRegistered ? allExpenses.reduce((s, e) => s + claimableInputVat(withLogbookShare(e, logbook)), 0) : 0,
        );

        const now = new Date();
        const months: MonthRow[] = Array.from({ length: 12 }, (_, k) => {
          const d = new Date(now.getFullYear(), now.getMonth() - (11 - k), 1);
          const label = d.toLocaleString("en-ZA", { month: "short" });
          const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          const income = allIncome
            .filter((e) => e.date.startsWith(monthStr))
            .reduce((s, e) => s + incomeExVat(e), 0);
          const expense = allExpenses
            .filter((e) => e.expense_date.startsWith(monthStr))
            .reduce((s, e) => s + Number(e.amount), 0);
          return { label, monthStr, income, expense };
        });
        setMonthlyData(months);
        hasLoaded.current = true;
      } catch (e) {
        console.warn("Reports load error:", e);
      } finally {
        setLoading(false);
        setRefreshing(false);
        isFetching.current = false;
      }
    },
    [user?.id, activeTaxYear],
  );

  // Fire when user becomes available while screen is already focused
  useEffect(() => { loadData(hasLoaded.current); }, [loadData]);

  useFocusEffect(
    useCallback(() => { loadData(hasLoaded.current); }, [loadData]),
  );

  useAppForeground(() => loadData(true));

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData(true);
  }, [loadData]);

  // Period slice
  const periodMonths = (() => {
    const now = new Date();
    switch (selectedPeriod) {
      case "1M": return monthlyData.slice(-1);
      case "3M": return monthlyData.slice(-3);
      case "6M": return monthlyData.slice(-6);
      case "YTD": {
        const yr = now.getFullYear();
        return monthlyData.filter((m) => m.monthStr.startsWith(`${yr}-`));
      }
      case "FY": {
        const [startYearStr] = activeTaxYear.split("/");
        const startYear = parseInt(startYearStr, 10);
        const fyStart = `${startYear}-03`;
        const fyEnd = `${startYear + 1}-02`;
        return monthlyData.filter((m) => m.monthStr >= fyStart && m.monthStr <= fyEnd);
      }
    }
  })();

  const periodIncome = periodMonths.reduce((s, m) => s + m.income, 0);
  const periodExpenses = periodMonths.reduce((s, m) => s + m.expense, 0);
  const periodNet = periodIncome - periodExpenses;

  // Trend vs previous equivalent period
  const periodLen = periodMonths.length;
  const prevMonths =
    selectedPeriod === "1M" || selectedPeriod === "3M" || selectedPeriod === "6M"
      ? monthlyData.slice(-(periodLen * 2), -periodLen)
      : [];
  const prevIncome = prevMonths.reduce((s, m) => s + m.income, 0);
  const prevExpenses = prevMonths.reduce((s, m) => s + m.expense, 0);
  const prevNet = prevIncome - prevExpenses;
  const incomeTrend = prevIncome > 0 ? Math.round(((periodIncome - prevIncome) / prevIncome) * 100) : null;
  const expenseTrend = prevExpenses > 0 ? Math.round(((periodExpenses - prevExpenses) / prevExpenses) * 100) : null;
  const netTrend = prevNet !== 0 ? Math.round(((periodNet - prevNet) / Math.abs(prevNet)) * 100) : null;

  // Chart highlight: month with highest income
  const hlIdx =
    periodMonths.length > 0
      ? periodMonths.reduce(
          (best, m, i) => (m.income > periodMonths[best].income ? i : best),
          periodMonths.length - 1,
        )
      : 0;
  const chartData = periodMonths.map((m, i) => ({ ...m, highlight: i === hlIdx }));

  const periodRangeLabel = (() => {
    if (periodMonths.length === 0) return "";
    const first = periodMonths[0].label;
    const last = periodMonths[periodMonths.length - 1].label;
    return periodMonths.length === 1 ? first : `${first} \u2192 ${last}`;
  })();

  const chartTitle = (() => {
    switch (selectedPeriod) {
      case "1M": return "1-month overview";
      case "3M": return "3-month overview";
      case "6M": return "6-month overview";
      case "YTD": return "Year to date";
      case "FY": return "Full year";
    }
  })();

  const daysToDeadline = getDaysToDeadline();
  const hasChartData = periodMonths.some((m) => m.income > 0 || m.expense > 0);

  // Routes to the summary if an estimate already exists for this tax year,
  // otherwise to the inputs screen to create one — same pattern as the entry
  // points on app/tax-summary.tsx and app/category-breakdown.tsx.
  const handleTaxLiabilityPress = () => {
    router.push((taxLiability ? "/tax-liability-summary" : "/tax-liability-inputs") as any);
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title="Reports"
        showBack
        right={
          <TouchableOpacity
            onPress={() => router.push("/tax-year-selector" as any)}
            style={{
              flexDirection: "row", alignItems: "center", gap: 6,
              paddingHorizontal: 10, paddingVertical: 5,
              borderRadius: 100, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.border,
            }}
          >
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colour.primary }} />
            <Text style={{ fontSize: 11, fontWeight: "600", color: colour.accentDeep }}>
              FY {activeTaxYear}
            </Text>
            <IconSymbol name="chevron.right" size={10} color={colour.accentDeep} />
          </TouchableOpacity>
        }
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colour.primary}
            colors={[colour.primary]}
          />
        }
      >
        {loading ? (
          <View style={{ alignItems: "center", paddingTop: 80 }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : (
          <>
            {/* ── 1. Overview chart card (white) ─────────────────────────── */}
            {hasChartData && (
              <View style={{
                backgroundColor: colour.white,
                borderRadius: radius.xl,
                padding: 18,
                marginTop: 12,
                marginBottom: 14,
                borderWidth: 1,
                borderColor: colour.borderLight,
              }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <Text style={{ fontSize: 10, fontWeight: "700", color: colour.textSub, letterSpacing: 1, textTransform: "uppercase" }}>
                    {chartTitle}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 12 }}>
                    {[
                      { c: colour.primary, l: "Income" },
                      { c: colour.danger,  l: "Expenses" },
                    ].map((item) => (
                      <View key={item.l} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: item.c }} />
                        <Text style={{ fontSize: 9.5, color: colour.textSub, fontWeight: "500" }}>{item.l}</Text>
                      </View>
                    ))}
                  </View>
                </View>

                <Text style={{ fontSize: 28, fontWeight: "800", color: colour.text, letterSpacing: -1, marginBottom: 2 }}>
                  {fmtAmount(periodNet)}
                </Text>
                <Text style={{ fontSize: 11, color: colour.textSub, marginBottom: 18 }}>
                  Net · {periodRangeLabel}
                </Text>

                <StackedBarChart data={chartData} />
              </View>
            )}

            {/* ── 2. Period tabs ──────────────────────────────────────────── */}
            <View style={{
              flexDirection: "row",
              backgroundColor: colour.white,
              borderRadius: 100,
              padding: 3,
              marginBottom: 14,
              borderWidth: 1,
              borderColor: colour.borderLight,
            }}>
              {PERIODS.map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => setSelectedPeriod(p)}
                  style={{
                    flex: 1, alignItems: "center", paddingVertical: 7,
                    borderRadius: 100,
                    backgroundColor: selectedPeriod === p ? colour.primary : "transparent",
                  }}
                >
                  <Text style={{
                    fontSize: 12, fontWeight: "600",
                    color: selectedPeriod === p ? colour.white : colour.textSub,
                  }}>
                    {p}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* ── 3. Snapshot row (Income / Expenses / Net) ──────────────── */}
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
              {[
                {
                  label: "Income",
                  amount: periodIncome,
                  trend: incomeTrend,
                  trendGood: (t: number) => t >= 0,
                },
                {
                  label: "Expenses",
                  amount: periodExpenses,
                  trend: expenseTrend,
                  trendGood: (t: number) => t <= 0,
                },
                {
                  label: "Net",
                  amount: periodNet,
                  trend: netTrend,
                  amountColour: periodNet >= 0 ? colour.accentDeep : colour.danger,
                  trendGood: (t: number) => t >= 0,
                },
              ].map((card) => (
                <View key={card.label} style={{
                  flex: 1,
                  backgroundColor: colour.white,
                  borderRadius: radius.md,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: colour.borderLight,
                }}>
                  <Text style={{
                    fontSize: 9, fontWeight: "600", color: colour.textSub,
                    letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 6,
                  }}>
                    {card.label}
                  </Text>
                  <Text style={{
                    fontSize: 17, fontWeight: "800", letterSpacing: -0.5,
                    color: (card as any).amountColour ?? colour.text,
                    marginBottom: 2,
                  }}>
                    {fmtShort(Math.abs(card.amount))}
                  </Text>
                  {card.trend !== null && (
                    <View style={{
                      flexDirection: "row", alignItems: "center",
                      backgroundColor: card.trendGood(card.trend!) ? colour.brandTeal + "2E" : colour.dangerBg,
                      paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6,
                      alignSelf: "flex-start",
                    }}>
                      <Text style={{
                        fontSize: 9, fontWeight: "700",
                        color: card.trendGood(card.trend!) ? colour.text : colour.danger,
                      }}>
                        {card.trend! >= 0 ? "\u25B2" : "\u25BC"} {Math.abs(card.trend!)}%
                      </Text>
                    </View>
                  )}
                </View>
              ))}
            </View>

            {/* ── 4. Total deductions strip (periwinkle) ──────────────────── */}
            <View style={{
              backgroundColor: colour.primary,
              borderRadius: radius.md,
              padding: 16,
              paddingHorizontal: 18,
              marginBottom: 14,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              overflow: "hidden",
            }}>
              <View style={{
                position: "absolute", width: 100, height: 100, borderRadius: 50,
                backgroundColor: "rgba(255,255,255,0.12)", top: -30, right: -20,
              }} />
              <View>
                <Text style={{ fontSize: 10, fontWeight: "600", color: "rgba(255,255,255,0.6)", letterSpacing: 0.5, marginBottom: 4 }}>
                  TOTAL DEDUCTIONS · {activeTaxYear}
                </Text>
                <Text style={{ fontSize: 24, fontWeight: "800", color: colour.white, letterSpacing: -1 }}>
                  {fmtAmount(fyDeductions)}
                </Text>
                {daysToDeadline > 0 && (
                  <Text style={{ fontSize: 10, color: "rgba(255,255,255,0.5)", marginTop: 2 }}>
                    {daysToDeadline} days to deadline
                  </Text>
                )}
              </View>
              <View style={{ alignItems: "flex-end", gap: 4 }}>
                <View style={{ backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 8, padding: 6, paddingHorizontal: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: colour.white }}>{receiptCount}</Text>
                  <Text style={{ fontSize: 8, color: "rgba(255,255,255,0.55)", marginTop: 1 }}>RECEIPTS</Text>
                </View>
                <View style={{ backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 8, padding: 6, paddingHorizontal: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: colour.white }}>{totalKm} km</Text>
                  <Text style={{ fontSize: 8, color: "rgba(255,255,255,0.55)", marginTop: 1 }}>MILEAGE</Text>
                </View>
              </View>
            </View>

            {/* ── 4b. Tax Refund or Bill (noir) — what you actually owe/get back,
                as distinct from the deduction-based estimate above ────────── */}
            <TouchableOpacity
              onPress={handleTaxLiabilityPress}
              activeOpacity={0.85}
              style={{
                backgroundColor: colour.noir,
                borderRadius: radius.md,
                padding: 16,
                paddingHorizontal: 18,
                marginBottom: 14,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                overflow: "hidden",
              }}
            >
              <View style={{
                position: "absolute", width: 100, height: 100, borderRadius: 50,
                backgroundColor: colour.primary, opacity: 0.35, top: -30, right: -20,
              }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: "600", color: colour.onNoir2, letterSpacing: 0.5, marginBottom: 4 }}>
                  {taxLiability
                    ? taxLiability.final_liability > 0
                      ? "YOU OWE SARS"
                      : taxLiability.final_liability < 0
                        ? "SARS OWES YOU"
                        : "TAX REFUND OR BILL"
                    : "TAX REFUND OR BILL"}
                </Text>
                {taxLiability ? (
                  <Text style={{
                    fontSize: 24, fontWeight: "800", letterSpacing: -1,
                    color: taxLiability.final_liability > 0 ? colour.danger : taxLiability.final_liability < 0 ? colour.brandTeal : colour.onNoir,
                  }}>
                    {fmtSignedAmount(taxLiability.final_liability)}
                  </Text>
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                    See what you owe or get back
                  </Text>
                )}
                <Text style={{ fontSize: 10, color: colour.onNoir2, marginTop: 4 }}>
                  {taxLiability ? "Tap to see the details" : "Tap to find out what you owe or get back"}
                </Text>
              </View>
              <View style={{
                width: 32, height: 32, borderRadius: 16,
                backgroundColor: "transparent",
                alignItems: "center", justifyContent: "center",
              }}>
                <IconSymbol name="chevron.right" size={14} color={colour.white} />
              </View>
            </TouchableOpacity>

            {/* ── 4b2. Tax tools ───────────────────────────────────────────── */}
            <SectionLabel>Tax tools</SectionLabel>
            <LinkGroup
              links={onTurnover
                ? TAX_TOOLS_LINKS.map((l) => l.route === "/tax-summary"
                  ? { ...l, sub: "Turnover tax and payments", route: "/turnover-tax-summary" }
                  : l)
                : TAX_TOOLS_LINKS}
              onPress={(route) => router.push(route as any)}
            />

            {/* ── 4c. VAT (noir, elevated) ─────────────────────────────────── */}
            <TouchableOpacity
              onPress={() => router.push("/vat-summary" as any)}
              activeOpacity={0.85}
              style={{
                backgroundColor: colour.noir,
                borderRadius: radius.md,
                padding: 16,
                paddingHorizontal: 18,
                marginBottom: 14,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                overflow: "hidden",
              }}
            >
              <View style={{
                position: "absolute", width: 100, height: 100, borderRadius: 50,
                backgroundColor: colour.brandTeal, opacity: 0.35, top: -30, right: -20,
              }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: "600", color: colour.onNoir2, letterSpacing: 0.5, marginBottom: 4 }}>
                  VAT
                </Text>
                {vatRegistered ? (
                  <Text style={{ fontSize: 24, fontWeight: "800", letterSpacing: -1, color: colour.onNoir }}>
                    {fmtAmount(vatClaimable)} claimable
                  </Text>
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                    Not VAT registered
                  </Text>
                )}
                <Text style={{ fontSize: 10, color: colour.onNoir2, marginTop: 4 }}>
                  {vatRegistered ? "Tap to see the VAT you can claim back" : "Tap to register or see your VAT"}
                </Text>
              </View>
              <View style={{
                width: 32, height: 32, borderRadius: 16,
                backgroundColor: "transparent",
                alignItems: "center", justifyContent: "center",
              }}>
                <IconSymbol name="chevron.right" size={14} color={colour.white} />
              </View>
            </TouchableOpacity>

            {/* ── 4d. Mileage logbook (noir, same build as the VAT card) ─── */}
            {mileage && (
              <TouchableOpacity
                onPress={() => router.push(mileage.hasVehicle || mileage.trips > 0 ? "/mileage-history" : "/vehicle-form")}
                activeOpacity={0.85}
                style={{
                  backgroundColor: colour.noir,
                  borderRadius: radius.md,
                  padding: 16,
                  paddingHorizontal: 18,
                  marginBottom: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  overflow: "hidden",
                }}
              >
                <View style={{
                  position: "absolute", width: 100, height: 100, borderRadius: 50,
                  backgroundColor: colour.primary, opacity: 0.35, top: -30, right: -20,
                }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: "600", color: colour.onNoir2, letterSpacing: 0.5, marginBottom: 4 }}>
                    MILEAGE LOGBOOK
                  </Text>
                  {!mileage.hasVehicle && mileage.trips === 0 ? (
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                      Add your vehicle to start
                    </Text>
                  ) : mileage.isEmployee ? (
                    <Text style={{ fontSize: 24, fontWeight: "800", letterSpacing: -1, color: colour.onNoir }}>
                      {Math.round(mileage.workKm).toLocaleString("en-ZA")} work km
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 24, fontWeight: "800", letterSpacing: -1, color: colour.onNoir }}>
                      {fmtAmount(mileage.vehicleClaims)} to claim
                    </Text>
                  )}
                  <Text style={{ fontSize: 10, color: colour.onNoir2, marginTop: 4 }}>
                    {!mileage.hasVehicle
                      ? mileage.trips > 0
                        ? "Add your vehicle to finish your logbook"
                        : "Track your work trips for SARS"
                      : mileage.incompleteTrips > 0
                        ? `${mileage.incompleteTrips} trip${mileage.incompleteTrips === 1 ? " needs" : "s need"} more details`
                        : mileage.workUsePct == null
                          ? `${Math.round(mileage.workKm).toLocaleString("en-ZA")} work km · add your km readings`
                          : `${Math.round(mileage.workKm).toLocaleString("en-ZA")} work km · ${mileage.workUsePct.toFixed(0)}% work use`}
                  </Text>
                </View>
                <View style={{
                  width: 32, height: 32, borderRadius: 16,
                  backgroundColor: "transparent",
                  alignItems: "center", justifyContent: "center",
                }}>
                  <IconSymbol name="chevron.right" size={14} color={colour.white} />
                </View>
              </TouchableOpacity>
            )}

            {/* ── 5. Transactions ──────────────────────────────────────────── */}
            <SectionLabel>Transactions</SectionLabel>
            <LinkGroup links={TRANSACTIONS_LINKS} onPress={(route) => router.push(route as any)} />

            {/* ── 6. Export & SARS filing ─────────────────────────────────── */}
            <SectionLabel>Export & SARS filing</SectionLabel>

            {/* ── 6a. Export Receipts CTA ─────────────────────────────────── */}
            <TouchableOpacity
              onPress={() => router.push("/export-receipts" as any)}
              activeOpacity={0.85}
              style={{
                backgroundColor: colour.white,
                borderRadius: radius.lg,
                padding: 16, paddingHorizontal: 18,
                flexDirection: "row", alignItems: "center", gap: 14,
                borderWidth: 1, borderColor: colour.borderLight,
              }}
            >
              <View style={{
                width: 42, height: 42, borderRadius: 12,
                backgroundColor: colour.surface1,
                alignItems: "center", justifyContent: "center",
              }}>
                <IconSymbol name="doc.zipper" size={20} color={colour.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, letterSpacing: -0.3 }}>
                  Export receipts
                </Text>
                <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 2 }}>
                  ZIP of receipt images for a date range, as proof for SARS
                </Text>
              </View>
              <IconSymbol name="chevron.right" size={14} color={colour.textSub} />
            </TouchableOpacity>

            {/* ── 6b. Export ITR12 CTA ────────────────────────────────────── */}
            <TouchableOpacity
              onPress={() => router.push("/itr12-export-setup" as any)}
              activeOpacity={0.85}
              style={{
                backgroundColor: colour.noir,
                borderRadius: radius.lg,
                padding: 16, paddingHorizontal: 18,
                flexDirection: "row", alignItems: "center", gap: 14,
                overflow: "hidden",
                marginTop: space.sm,
              }}
            >
              <View style={{
                position: "absolute", width: 120, height: 120, borderRadius: 60,
                backgroundColor: colour.primary, opacity: 0.35, top: -40, right: -30,
              }} />
              <View style={{
                width: 42, height: 42, borderRadius: 12,
                backgroundColor: "transparent",
                alignItems: "center", justifyContent: "center",
              }}>
                <IconSymbol name="square.and.arrow.up" size={20} color={colour.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                  Export ITR12
                </Text>
                <Text style={{ fontSize: 11, color: colour.onNoir2, marginTop: 2 }}>
                  PDF · CSV · SARS-ready
                </Text>
              </View>
              <View style={{
                width: 32, height: 32, borderRadius: 16,
                backgroundColor: "transparent",
                alignItems: "center", justifyContent: "center",
              }}>
                <IconSymbol name="chevron.right" size={14} color={colour.white} />
              </View>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
