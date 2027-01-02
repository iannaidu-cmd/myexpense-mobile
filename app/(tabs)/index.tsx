import { AnnouncementModal } from "@/components/AnnouncementModal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { showNotice } from "@/components/NoticeHost";
import MXLogo from "@/components/MXLogo";
import { HomeTile } from "@/components/HomeTile";
import { NextSarsDateCard } from "@/components/NextSarsDateCard";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { UpdateAvailableBanner } from "@/components/UpdateAvailableBanner";
import { appVersionService } from "@/services/appVersionService";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { turnoverTaxService } from "@/services/turnoverTaxService";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { mileageService } from "@/services/mileageService";
import { updateWeeklySummary } from "@/services/notificationService";
import { getNotificationPrefs, scheduleSarsDateReminders } from "@/services/notificationService";
import { profileService } from "@/services/profileService";
import { payrollService } from "@/services/payrollService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { GRACE_PERIOD_DAYS, useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { irp5TotalPAYE, useIRP5Store } from "@/stores/irp5Store";
import { useTravelCheckStore } from "@/stores/travelCheckStore";
import { answeredFor, canClaimTravel, type TravelClaim } from "@/lib/travelCheck";
import { loadTravelClaim, sideIncomeTotals } from "@/services/travelClaimService";
import { isEnabled } from "@/lib/featureFlags";
import { effectiveEarningType, heroPaletteFor } from "@/lib/roles";
import { companySarsDatesFor, sarsDatesFor, type SarsDate } from "@/lib/sarsDates";
import { companyTaxFor } from "@/lib/companyFigures";
import { companyYearForLabel } from "@/lib/companyYear";
import { assetService } from "@/services/assetService";
import { companyDatesInput, companyDatesInputNow } from "@/services/companyDatesService";
import { companyTaxService } from "@/services/companyTaxService";
import { seasonalPopup, SeasonalPopupKind } from "@/lib/seasonalPopups";
import { incomeToCheckForVat, incomeVatCheckDoneKey, incomeVatCheckPopupKey } from "@/lib/itr12Summary";
import { INCOME_VAT_CHECK_TAX_YEAR } from "@/lib/vat";
import { CompanyCards, WorkspaceButton, WorkspaceSwitcher } from "@/components/CompanyHome";
import { CompanyTeamTiles, MemberHome } from "@/components/TeamHome";
import { sbcResult } from "@/lib/companyTax";
import { useActiveCompany, useCompanyStore, useSideRole } from "@/stores/companyStore";
import { colour, radius, space, typography } from "@/tokens";
import { AppReleaseInfo, Expense, TaxLiabilityEstimate } from "@/types/database";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { useFocusEffect, useRouter } from "expo-router";
import { getActiveCompanyId } from "@/lib/workspace";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const formatZAR = (amount: number) =>
  `R ${amount.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (dateStr: string) => {
  const date = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
};

// ── Once-off dashboard popups ─────────────────────────────────────────────────
// One seasonal notice whose dates, wording and storage key are derived from
// the calendar in lib/seasonalPopups.ts, so it rolls forward every year:
// - period2: provisional tax period 2 of the tax year currently running.
// A "taxSeasonOpen" notice was removed on 2026-11-23.
// A "period1" notice (tax year started 1 Mar) used to exist here too, but
// was removed: every new user installing after 1 Mar sees it as already due,
// so it fired back-to-back with other notices on first launch for anyone
// who signs up after mid-year — not just a testing artifact.
// - incomeVatCheck: once, for VAT vendors with 2025/26 business income saved
//   before income could hold VAT (lib/itr12Summary.ts incomeToCheckForVat).
type PopupKind = "period2" | "billingIssue" | "incomeVatCheck";

// Module-level (not component state) so it survives the Home screen
// remounting within the same app run — e.g. navigating to another stack
// screen and back — without waiting on the AsyncStorage write in
// markPopupSeen to flush. AsyncStorage remains the source of truth across
// app restarts; this only closes the gap within a single session.
const dismissedThisSession = new Set<PopupKind>();

// Keyed by the exact billing_issue_detected_at timestamp (not a calendar key
// like the two seasonal popups) so a resolved-then-recurring billing issue re-shows
// the warning instead of staying silently suppressed by an old dismissal.
function billingIssuePopupKey(detectedAtIso: string): string {
  return `@myexpense:seen_billing_issue_popup:${detectedAtIso}`;
}

type PopupContent = {
  icon: string;
  iconColour: string;
  eyebrow?: string;
  title: string;
  subtitle: string;
  rows: { label: string; value: string }[];
  primaryLabel: string;
};

// Icon + button for the seasonal popups; their dates and wording come from
// lib/seasonalPopups.ts.
const SEASONAL_POPUP_CHROME: Record<SeasonalPopupKind, Pick<PopupContent, "icon" | "iconColour" | "primaryLabel">> = {
  period2: { icon: "calendar", iconColour: colour.warning, primaryLabel: "Continue tracking" },
};

// Content is resolved at render/check time: the seasonal popups' dates come
// from the calendar, and billingIssue's rows depend on billingIssueDetectedAt.
// Returns null only if a seasonal popup's window has closed since it was
// shown (left open across midnight on its last day).
function getPopupContent(
  kind: PopupKind,
  billingIssueDetectedAt: string | null,
  incomeVatCheckCount = 0,
): PopupContent | null {
  if (kind === "incomeVatCheck") {
    return {
      icon: "doc.text.fill",
      iconColour: colour.primary,
      eyebrow: "VAT on income",
      title: `Check your ${INCOME_VAT_CHECK_TAX_YEAR} income`,
      subtitle:
        "You're registered for VAT, and you can now mark income that includes VAT. VAT isn't part of your income for tax, so we take it off. Open each payment from a South African client and switch on Includes VAT. Payments from overseas clients usually have no VAT, so leave those as they are.",
      rows: [{ label: "Payments to check", value: String(incomeVatCheckCount) }],
      primaryLabel: "Check my income",
    };
  }
  if (kind !== "billingIssue") {
    const popup = seasonalPopup(kind);
    return popup ? { ...SEASONAL_POPUP_CHROME[kind], ...popup.content } : null;
  }

  const deadline = billingIssueDetectedAt
    ? new Date(new Date(billingIssueDetectedAt).getTime() + GRACE_PERIOD_DAYS * 86_400_000)
    : null;
  return {
    icon: "exclamationmark.triangle.fill",
    iconColour: colour.danger,
    eyebrow: "Payment issue",
    title: "We couldn't charge your card",
    subtitle: `Your last renewal payment didn't go through. Your Pro access keeps working for now. Update your payment method before the deadline below to avoid losing it.`,
    rows: deadline
      ? [{ label: "Access blocked if unresolved by", value: deadline.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) }]
      : [],
    primaryLabel: "Update payment method",
  };
}

function PeriodCard({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <View
      style={{
        borderRadius: 14,
        overflow: "hidden",
        marginBottom: 18,
        width: "100%",
        gap: 1,
      }}
    >
      {rows.map((row, i) => (
        <View
          key={i}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "baseline",
            paddingVertical: 11,
            paddingHorizontal: 14,
            backgroundColor: colour.noir2,
          }}
        >
          <Text style={{ fontSize: 11.5, color: colour.onNoir2, fontWeight: "600" }}>
            {row.label}
          </Text>
          <Text style={{ fontSize: 12.5, color: colour.onNoir, fontWeight: "700", textAlign: "right" }}>
            {row.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

// Employee Home cards (prototype B3). Before the first IRP5 of the tax year
// the person is asked for it, because the estimate is built from it.
function EmployeeCards({
  irp5Count, onIRP5s, onAddIRP5, onDeductions, travel, onTravelCheck, onTravelClaim, sideIncome, onSideIncome,
}: {
  /** B10: income and expenses on the side, when "I also earn on the side" is on. */
  sideIncome: { income: number; expenses: number } | null;
  onSideIncome: () => void;
  irp5Count: number;
  onIRP5s: () => void;
  onAddIRP5: () => void;
  onDeductions: () => void;
  /** Phase 2 employee builds: "check" until the travel check is done for the
   *  year, the claim once it says they may claim, else null (no card). */
  travel: { kind: "check" } | { kind: "claim"; amount: number | null; workKm: number } | null;
  onTravelCheck: () => void;
  onTravelClaim: () => void;
}) {
  return (
    <View style={{ marginTop: 4 }}>
      {travel?.kind === "check" && (
        <HomeTile
          icon="car.fill"
          tone="primary"
          title="Can you claim travel?"
          subtitle="Three quick questions"
          onPress={onTravelCheck}
        />
      )}
      {travel?.kind === "claim" && (
        <HomeTile
          icon="car.fill"
          tone="primary"
          title="Travel claim"
          subtitle={`${Math.round(travel.workKm).toLocaleString("en-ZA")} work km`}
          value={travel.amount != null ? `R ${Math.round(travel.amount).toLocaleString("en-ZA")}` : undefined}
          onPress={onTravelClaim}
        />
      )}
      {irp5Count === 0 && (
        <View style={{
          backgroundColor: colour.white, borderRadius: radius.lg,
          borderWidth: 1, borderColor: colour.borderLight,
          padding: 16, marginBottom: 10,
        }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{
              width: 46, height: 46, borderRadius: 13, backgroundColor: colour.gold,
              alignItems: "center", justifyContent: "center",
            }}>
              <IconSymbol name="doc.text.fill" size={22} color={colour.noir} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>
                Add your IRP5 to see your estimate
              </Text>
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
                The tax form your employer gives you.
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={onAddIRP5}
            activeOpacity={0.85}
            style={{
              marginTop: 14, height: 48, borderRadius: radius.pill,
              backgroundColor: colour.primary, alignItems: "center", justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.white }}>Add your IRP5</Text>
          </TouchableOpacity>
        </View>
      )}
      {sideIncome && (
        <HomeTile
          icon="arrow.down.left"
          tone="primary"
          title="Side income"
          subtitle={`Income ${randText(sideIncome.income)} · Expenses ${randText(sideIncome.expenses)}`}
          value={randText(sideIncome.income - sideIncome.expenses)}
          onPress={onSideIncome}
        />
      )}
      <HomeTile
        icon={"custom.deductions" as any}
        tone="teal"
        title="Deductions"
        subtitle="Retirement and medical aid"
        onPress={onDeductions}
      />
      <HomeTile
        icon="doc.text.fill"
        tone="gold"
        title="IRP5s"
        subtitle="From your employer"
        value={irp5Count > 0 ? String(irp5Count) : undefined}
        onPress={onIRP5s}
      />
    </View>
  );
}

const randText = (n: number) => `${n < 0 ? "-" : ""}R ${Math.round(Math.abs(n)).toLocaleString("en-ZA")}`;

export default function HomeScreen() {
  const router = useRouter();
  const { user, billingIssueDetectedAt, earningType, hasSideIncome, setSideIncome } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();
  // Phase 2 (brief 5.2): the hero and its two figures depend on how the
  // person earns. With the flag off, Home is exactly the live one.
  const phase2 = isEnabled("phase2_roles");
  const role = effectiveEarningType(earningType);
  // An owner paid a salary by their company is an employee on their own
  // side (lib/roles.ts sideRole); with a company open they are the employer.
  const side = useSideRole();
  const isEmployee = phase2 && side === "employee";
  // C2: an employer sees their company, or their personal profile (the
  // self-employed Home) after switching to it.
  const isEmployer = phase2 && role === "employer";
  const company = useActiveCompany();
  const companies = useCompanyStore((s) => s.companies);
  const companiesLoaded = useCompanyStore((s) => s.loadedFor != null);
  const switchWorkspace = useCompanyStore((s) => s.switchTo);
  const isCompany = isEmployer && !!company;
  const workspaceKey = isCompany ? company!.id : "personal";
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [companyFig, setCompanyFig] = useState<{ deductions: number; vatOwed: number; allowances: number; capitalGain?: number; turnoverCapital?: number; financialGain?: number } | null>(null);
  const palette = heroPaletteFor(isCompany ? "employer" : side === "employer" ? "self_employed" : side);
  const irp5Entries = useIRP5Store((s) => s.entries);
  const loadIRP5 = useIRP5Store((s) => s.load);
  // Salary: IRP5 income saved for this tax year. Tax paid: the PAYE on those
  // IRP5s (source code 4102).
  const [salary, setSalary] = useState(0);
  const payePaid = irp5TotalPAYE(irp5Entries, activeTaxYear);
  const irp5ThisYear = irp5Entries.filter((e) => e.taxYear === activeTaxYear).length;
  // B3: the travel card (phase2_employee builds only).
  const employeeScreens = isEmployee && isEnabled("phase2_employee");
  const travelAnswers = useTravelCheckStore((s) => s.answers);
  const loadTravelAnswers = useTravelCheckStore((s) => s.load);
  const [travelClaimFig, setTravelClaimFig] = useState<TravelClaim | null>(null);
  const travelCard = !employeeScreens
    ? null
    : !answeredFor(travelAnswers, activeTaxYear)
      ? ({ kind: "check" } as const)
      : canClaimTravel(travelAnswers, activeTaxYear)
        ? ({ kind: "claim", amount: travelClaimFig?.claim ?? null, workKm: travelClaimFig?.workKm ?? 0 } as const)
        : null;
  // B10: side income for an employee. Add income asks what kind it is while
  // side income is off; choosing side income switches it on.
  const sideIncomeOn = employeeScreens && hasSideIncome;
  const [sideIncome, setSideIncomeFig] = useState<{ income: number; expenses: number } | null>(null);
  const [askIncomeKind, setAskIncomeKind] = useState(false);
  const onAddIncome = () => {
    if (employeeScreens && !hasSideIncome) setAskIncomeKind(true);
    else router.push("/add-income" as any);
  };
  const chooseSideIncome = async () => {
    setAskIncomeKind(false);
    try {
      await setSideIncome(true);
    } catch {
      showNotice({ title: "Couldn't switch on side income", message: "Please check your internet connection and try again." });
      return;
    }
    router.push("/add-income" as any);
    showNotice({
      title: "Side income is on",
      message: "Your SARS dates now include provisional tax.",
      tone: "success",
    });
  };
  // F14: the next SARS date, while "Remind me 7 days before" is on.
  const [sarsDates, setSarsDates] = useState<SarsDate[]>([]);

  const [firstName, setFirstName] = useState("");
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [totalIncome, setTotalIncome] = useState(0);
  const [recentExpenses, setRecentExpenses] = useState<Expense[]>([]);
  const [recentIncome, setRecentIncome] = useState<any[]>([]);
  const [taxLiability, setTaxLiability] = useState<TaxLiabilityEstimate | null>(null);
  // F3: registered for turnover tax this tax year. The hero shows the year's
  // turnover tax instead of the income tax estimate (phase2_breaks only).
  const [turnoverHero, setTurnoverHero] = useState<{ tax: number; sales: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showRefreshHint, setShowRefreshHint] = useState(false);
  const [duePopup, setDuePopup] = useState<PopupKind | null>(null);
  // 2025/26 business income a VAT vendor may need to mark as including VAT.
  const [incomeVatCheckCount, setIncomeVatCheckCount] = useState(0);
  const [updateInfo, setUpdateInfo] = useState<AppReleaseInfo | null>(null);
  const isFetching = useRef(false);
  const reloadAfter = useRef(false);
  const loadDataRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});
  // Which user + tax year the figures on screen belong to.
  const loadedFor = useRef<string | null>(null);
  const appStateRef = useRef(AppState.currentState);

  const now = new Date();
  const hour = now.getHours();
  const dayName = DAY_NAMES[now.getDay()];
  const greeting = hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";

  const loadData = useCallback(async (silent = false) => {
    if (!user) { setLoading(false); setRefreshing(false); return; }
    // A load for an older role or year is still running: run again when it
    // ends, or the figures for the new one never load until Home refocuses.
    if (isFetching.current) { reloadAfter.current = true; return; }
    isFetching.current = true;
    if (!silent) setLoading(true);
    // Cleared in finally — otherwise it fires after every successful load and
    // rejects a promise nobody awaits (same bug as REACT-NATIVE-M).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), 25_000);
    });
    // The workspace this load reads. If the owner switches (or the company
    // store finishes loading) while it runs, its figures belong to the other
    // workspace: drop them and load again, so personal figures never show
    // under the company's name.
    const readsFor = getActiveCompanyId();
    const switched = () => getActiveCompanyId() !== readsFor;
    try {
      const [profile, totals, incomeTotals, recent, recentInc, liabilityEstimate, trips] = await Promise.race([
        Promise.all([
          profileService.getProfile(user.id),
          expenseService.getTotals(user.id, activeTaxYear, isCompany ? !!company?.vat_number : false),
          incomeService.getTotals(user.id, activeTaxYear),
          expenseService.getRecentExpenses(user.id, 5),
          incomeService.getRecentIncome(user.id, 5, activeTaxYear),
          // Recalculated against current deductions rather than read as
          // stored, so "SARS owes you" always includes every saving: vehicle
          // costs, wear & tear and everything else logged since it was saved.
          // A company's tax is worked out below, never the personal estimate.
          isCompany
            ? Promise.resolve(null)
            : taxLiabilityService.refreshEstimate(user.id, activeTaxYear)
                .then((r) => r?.estimate ?? null)
                .catch(() => taxLiabilityService.getEstimate(user.id, activeTaxYear).catch(() => null)),
          // For the weekly summary reminder. null = couldn't load, so the
          // reminder keeps its last text.
          isCompany ? Promise.resolve(null) : mileageService.getTripSummary(user.id, activeTaxYear).catch(() => null),
        ]),
        timeout,
      ]);
      if (switched()) { reloadAfter.current = true; return; }
      if (trips) {
        updateWeeklySummary({
          expenseCount: totals.receiptCount,
          claimable: totals.totalDeductions,
          tripCount: trips.count,
          businessKm: trips.km,
        });
      }
      if (profile?.full_name) setFirstName(profile.full_name.split(" ")[0]);
      if (isEnabled("phase2_breaks") && !isCompany && onTurnoverTaxFor(profile?.turnover_tax_registered_on, activeTaxYear)) {
        turnoverTaxService
          .load(user.id, activeTaxYear)
          .then((t) => setTurnoverHero(t.onTurnoverTax && t.year.tax != null ? { tax: t.year.tax, sales: t.year.sales.sales } : null))
          .catch(() => setTurnoverHero(null));
      } else {
        setTurnoverHero(null);
      }
      // SARS dates: the person's own, or with a company open the company's
      // (C15). Reminders cover both, so switching workspace drops none.
      if (phase2) {
        const prefs = await getNotificationPrefs();
        const own = prefs.sarsDeadlines ? sarsDatesFor({
          earningType: side,
          hasSideIncome,
          turnoverTaxRegisteredOn: isEnabled("phase2_breaks") ? profile?.turnover_tax_registered_on : null,
          payroll: isEnabled("phase2_breaks") && !isCompany && side === "self_employed"
            ? await payrollService.personPayrollDates(user.id).catch(() => null)
            : null,
          vatCategory: isEnabled("phase2_breaks") && profile?.vat_registered ? (profile.vat_category ?? null) : null,
        }) : [];
        const co = prefs.sarsDeadlines && isCompany
          ? companySarsDatesFor(await companyDatesInput(company!).catch(() => companyDatesInputNow(company!)))
          : [];
        setSarsDates(isCompany ? co : own);
        scheduleSarsDateReminders([...own, ...co]);
      }
      if (isEmployee) {
        loadIRP5();
        if (employeeScreens) {
          loadTravelAnswers(true)
            .then(() => loadTravelClaim(user.id, activeTaxYear))
            .then(setTravelClaimFig)
            .catch(() => {});
          if (sideIncomeOn) {
            sideIncomeTotals(user.id, activeTaxYear).then(setSideIncomeFig).catch(() => {});
          } else {
            setSideIncomeFig(null);
          }
        }
        incomeService
          .getIncome(user.id, activeTaxYear)
          .then((rows) => setSalary(rows.filter((r) => r.category === "IRP5").reduce((t, r) => t + Number(r.amount || 0), 0)))
          .catch(() => {});
      }
      setTotalExpenses(totals.totalExpenses);
      setTotalIncome(incomeTotals.totalIncome);
      setRecentExpenses(recent);
      setRecentIncome(recentInc);
      setTaxLiability(liabilityEstimate);
      if (isCompany) {
        // The company's own financial year, the same sums as Reports,
        // provisional tax and the ITR14 pack (lib/companyFigures.ts).
        const year = companyYearForLabel(company!.year_end_month, activeTaxYear);
        const [t, allowances] = await Promise.all([
          companyTaxService.yearTotals(user.id, company!, year),
          assetService.allowancesForYear(company!, year).catch(() => 0),
        ]);
        if (switched()) { reloadAfter.current = true; return; }
        setTotalIncome(t.income);
        setTotalExpenses(t.expenses);
        setCompanyFig({ deductions: t.deductions, vatOwed: t.outputVat - t.inputVat, allowances, capitalGain: t.capitalGain, turnoverCapital: t.turnoverCapital, financialGain: t.financialGain });
      } else {
        setCompanyFig(null);
      }
      if (profile?.vat_registered && !isCompany) {
        incomeService
          .getIncome(user.id, INCOME_VAT_CHECK_TAX_YEAR)
          .then((rows) => setIncomeVatCheckCount(incomeToCheckForVat(rows).length))
          .catch(() => {});
      } else {
        setIncomeVatCheckCount(0);
      }
      loadedFor.current = `${user.id}|${activeTaxYear}|${workspaceKey}`;
      setShowRefreshHint(false);
    } catch (e) {
      console.warn("HomeScreen load error:", e);
    } finally {
      clearTimeout(timer);
      setLoading(false);
      setRefreshing(false);
      isFetching.current = false;
      if (reloadAfter.current) {
        reloadAfter.current = false;
        loadDataRef.current(true);
      }
    }
  }, [user?.id, activeTaxYear, phase2, role, side, isEmployee, loadIRP5, employeeScreens, loadTravelAnswers, sideIncomeOn, hasSideIncome, isCompany, workspaceKey, company]);
  useEffect(() => { loadDataRef.current = loadData; }, [loadData]);

  // Fire when auth initialises (user changes null → User)
  // Runs on first focus (mount) and again whenever loadData changes while
  // focused. Silent once data exists, so returning to the tab doesn't re-show
  // the spinner.
  useFocusEffect(
    // Silent only if the figures shown are already for this user and tax year.
    useCallback(() => {
      loadData(loadedFor.current === `${user?.id}|${activeTaxYear}|${workspaceKey}`);
    }, [loadData, user?.id, activeTaxYear])
  );

  // Show refresh hint + attempt auto-reload when app returns from background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (appStateRef.current?.match(/inactive|background/) && next === 'active') {
        setShowRefreshHint(true);
        loadData(true);
      }
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, [loadData]);

  // Show each once-off popup at most once, gated by an AsyncStorage flag so
  // dismissing it (or reopening the app) never shows it again. Only ONE
  // <AnnouncementModal> is ever rendered — on Android, mounting a second
  // <Modal> while the first is closing caused touch events to bleed through
  // to the wrong popup's handler (the popup would flash and immediately
  // navigate using the *previous* popup's action). A single shared modal
  // whose content is keyed off `duePopup` makes that class of bug
  // structurally impossible.
  const checkDuePopup = useCallback(async (): Promise<PopupKind | null> => {
    // Billing issue checked first — a payment problem is more urgent/
    // actionable than the seasonal reminders below.
    if (billingIssueDetectedAt) {
      const seenBilling = await AsyncStorage.getItem(billingIssuePopupKey(billingIssueDetectedAt));
      if (!seenBilling) return "billingIssue";
    }
    // Before the seasonal reminder: it affects the figures already shown.
    if (incomeVatCheckCount > 0 && user) {
      const [seen, done] = await Promise.all([
        AsyncStorage.getItem(incomeVatCheckPopupKey(user.id)),
        AsyncStorage.getItem(incomeVatCheckDoneKey(user.id)),
      ]);
      if (!seen && !done) return "incomeVatCheck";
    }
    // Returns null outside its window, so only a popup currently open counts.
    for (const kind of ["period2"] as const) {
      const popup = seasonalPopup(kind);
      if (popup && !(await AsyncStorage.getItem(popup.key))) return kind;
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingIssueDetectedAt, incomeVatCheckCount, user?.id]);

  useEffect(() => {
    if (!user) return;
    checkDuePopup().then((due) => {
      if (due && !dismissedThisSession.has(due)) setDuePopup((current) => current ?? due);
    });
    // authStore recreates the `user` object on every Supabase auth event
    // (token refresh, INITIAL_SESSION, ...), not just on real login/logout.
    // Depending on `user` here reran this check — and could re-summon an
    // already-dismissed popup — on refresh events unrelated to auth state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, checkDuePopup]);

  const markPopupSeen = useCallback(async (kind: PopupKind) => {
    if (kind === "billingIssue") {
      if (billingIssueDetectedAt) await AsyncStorage.setItem(billingIssuePopupKey(billingIssueDetectedAt), "1");
      return;
    }
    if (kind === "incomeVatCheck") {
      if (user) await AsyncStorage.setItem(incomeVatCheckPopupKey(user.id), "1");
      return;
    }
    const popup = seasonalPopup(kind);
    if (popup) await AsyncStorage.setItem(popup.key, "1");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingIssueDetectedAt, user?.id]);

  // Dismiss via X/backdrop — stays on the dashboard. If another popup is
  // already due, it opens after a short delay so the modal's close
  // animation finishes first instead of instantly swapping content.
  const dismissPopup = useCallback(() => {
    const kind = duePopup;
    setDuePopup(null);
    if (!kind) return;
    dismissedThisSession.add(kind);
    (async () => {
      await markPopupSeen(kind);
      const next = await checkDuePopup();
      if (next) setTimeout(() => setDuePopup(next), 400);
    })();
  }, [duePopup, markPopupSeen, checkDuePopup]);

  // billingIssue's primary action needs to navigate (to subscription
  // management) in addition to dismissing — the other two kinds just dismiss.
  const handlePopupPrimary = useCallback(() => {
    const kind = duePopup;
    dismissPopup();
    if (kind === "billingIssue") router.push("/subscription-manage" as any);
    if (kind === "incomeVatCheck")
      router.push({ pathname: "/income-history", params: { taxYear: INCOME_VAT_CHECK_TAX_YEAR } } as any);
  }, [duePopup, dismissPopup, router]);

  // Soft "update available" nudge — compares the installed native build
  // number (not the marketing version, since buildNumber/versionCode bump
  // on every native release even when expo.version doesn't) against
  // app_release_info. Checked once per app open, not on every focus, since
  // the installed build can't change mid-session. Dismissal is keyed by
  // latest_build so it re-appears once a newer release ships, but never
  // nags again for the same one.
  useEffect(() => {
    if (!user || Platform.OS === "web") return;
    (async () => {
      try {
        const platform = Platform.OS === "ios" ? "ios" : "android";
        const release = await appVersionService.getLatestRelease(platform);
        if (!release) return;
        const installedBuild = parseInt(Application.nativeBuildVersion ?? "0", 10);
        if (!installedBuild || installedBuild >= release.latest_build) return;
        const dismissKey = `@myexpense:seen_update_${platform}_${release.latest_build}`;
        const dismissed = await AsyncStorage.getItem(dismissKey);
        if (!dismissed) setUpdateInfo(release);
      } catch (e) {
        console.warn("Update check failed:", e);
      }
    })();
    // Same rationale as checkDuePopup above: depend on user?.id, not the
    // user object, which changes identity on every auth event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const dismissUpdateBanner = useCallback(() => {
    if (!updateInfo) return;
    const platform = Platform.OS === "ios" ? "ios" : "android";
    AsyncStorage.setItem(`@myexpense:seen_update_${platform}_${updateInfo.latest_build}`, "1");
    setUpdateInfo(null);
  }, [updateInfo]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setShowRefreshHint(false);
    loadData(true);
  }, [loadData]);

  const recentActivity = useMemo(() => {
    const expenses = recentExpenses.map(e => ({
      type: 'expense' as const,
      id: e.id,
      label: e.vendor,
      sublabel: e.category ?? "Expense",
      date: e.expense_date,
      amount: e.amount,
      isDeductible: e.is_deductible,
    }));
    const income = recentIncome.map(i => ({
      type: 'income' as const,
      id: i.id,
      label: i.source,
      sublabel: i.description ?? "Income",
      date: i.date,
      amount: i.amount,
      isDeductible: undefined,
    }));
    return [...expenses, ...income]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 6);
  }, [recentExpenses, recentIncome]);

  const cardShadow =
    Platform.OS === "ios"
      ? { shadowColor: "#0F0F1E", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3 }
      : { elevation: 1 };

  // C2 hero: company tax on income less deductible expenses and last year's
  // assessed loss, on the small business rates when it may qualify.
  const sbc = isCompany ? sbcResult(company!, totalIncome) : null;
  const companyCt = isCompany && companyFig
    ? companyTaxFor(
        { income: totalIncome, deductions: companyFig.deductions, capitalGain: companyFig.capitalGain, turnoverCapital: companyFig.turnoverCapital, financialGain: companyFig.financialGain },
        company!,
        companyFig.allowances,
        companyYearForLabel(company!.year_end_month, activeTaxYear).endIso,
      )
    : null;
  const companyTax = companyCt?.tax ?? 0;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: space.xxxl }}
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
        {/* ── Header row ── */}
        <View style={{
          flexDirection: "row", justifyContent: "space-between",
          alignItems: "center", marginBottom: 14, marginTop: 6,
        }}>
          {isEmployer && companies.length > 0 ? (
            <WorkspaceButton company={company} onPress={() => setSwitcherOpen(true)} />
          ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, marginRight: space.md }}>
            <View style={{
              width: 38, height: 38, borderRadius: 11,
              borderWidth: 1, borderColor: colour.borderLight,
              alignItems: "center", justifyContent: "center", overflow: "hidden",
            }}>
              <MXLogo size={26} variant="dark" />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ fontSize: 11, color: colour.textSub, fontWeight: "500" }}>{dayName}</Text>
              <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text, letterSpacing: -0.3, marginTop: 1 }}>
                {greeting}{firstName ? `, ${firstName}` : ""}
              </Text>
            </View>
          </View>
          )}

          {/* Bell button */}
          <TouchableOpacity
            onPress={() => router.push("/notifications-settings" as any)}
            style={{ position: "relative" }}
          >
            <View style={{
              width: 38, height: 38, borderRadius: 19,
              backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight,
              alignItems: "center", justifyContent: "center",
            }}>
              <IconSymbol name="bell.fill" size={16} color={colour.text} />
            </View>
          </TouchableOpacity>
        </View>

        {updateInfo && (
          <UpdateAvailableBanner
            version={updateInfo.latest_version}
            storeUrl={updateInfo.store_url}
            onDismiss={dismissUpdateBanner}
          />
        )}

        {/* C2: an employer who hasn't set up a company yet */}
        {isEmployer && companiesLoaded && companies.length === 0 && (
          <TouchableOpacity
            onPress={() => router.push("/company-setup" as any)}
            activeOpacity={0.85}
            style={{
              backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight,
              padding: 18, marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Set up your company</Text>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                Four short steps. Only the company name is needed.
              </Text>
            </View>
            <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
          </TouchableOpacity>
        )}

        {showRefreshHint && !loading && (
          <TouchableOpacity
            onPress={() => { setShowRefreshHint(false); loadData(false); }}
            activeOpacity={0.8}
            style={{
              flexDirection: "row", alignItems: "center", justifyContent: "center",
              gap: 6, backgroundColor: colour.primary, borderRadius: 20,
              paddingHorizontal: 16, paddingVertical: 8,
              alignSelf: "center", marginBottom: 12,
            }}
          >
            <IconSymbol name="arrow.clockwise" size={13} color={colour.white} />
            <Text style={{ color: colour.white, fontSize: 13, fontWeight: "600" }}>
              Tap to refresh
            </Text>
          </TouchableOpacity>
        )}

        {loading ? (
          <View style={{ alignItems: "center", paddingTop: space["5xl"] }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : (
          <>
            {/* ── Noir hero card ── */}
            <View style={{
              backgroundColor: phase2 ? palette.bg : colour.noir, borderRadius: radius.xl,
              padding: 24, paddingBottom: 28, marginBottom: 10, overflow: "hidden",
            }}>
              {/* Large circle top-right */}
              <View style={{
                position: "absolute",
                width: phase2 ? 220 : 200, height: phase2 ? 220 : 200, borderRadius: phase2 ? 110 : 100,
                backgroundColor: phase2 ? palette.large : colour.primary, opacity: phase2 ? 0.75 : 0.55,
                top: phase2 ? -60 : -70, right: phase2 ? -70 : -50,
              }} />
              {/* Small circle bottom-left */}
              <View style={{
                position: "absolute",
                width: phase2 ? 170 : 120, height: phase2 ? 170 : 120, borderRadius: phase2 ? 85 : 60,
                backgroundColor: phase2 ? palette.small : colour.primary, opacity: phase2 ? 0.9 : 0.25,
                bottom: phase2 ? -75 : -40, left: phase2 ? -55 : -20,
              }} />

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() =>
                  router.push((isCompany ? "/company-provisional-tax" : turnoverHero ? "/turnover-tax-summary" : taxLiability ? "/tax-liability-summary" : "/tax-liability-inputs") as any)
                }
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <View style={phase2
                    ? { width: 7, height: 7, borderRadius: 3.5, backgroundColor: palette.dot }
                    : { width: 6, height: 6, borderRadius: 3, backgroundColor: colour.primary }} />
                  <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "500" }}>
                    {isCompany ? "Company tax this year" : turnoverHero ? "Turnover tax this year" : taxLiability
                      ? taxLiability.final_liability > 0
                        ? (isEmployee ? "You may owe SARS" : "You owe SARS")
                        : taxLiability.final_liability < 0
                          ? (isEmployee ? "SARS may owe you" : "SARS owes you")
                          : "No amount owing or refund"
                      : "Your tax position"}
                  </Text>
                  {phase2 && (taxLiability || isCompany || turnoverHero) && (
                    <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "600", marginLeft: 6 }}>Estimate</Text>
                  )}
                </View>

                {isCompany ? (
                  <Text style={{ fontSize: 56, lineHeight: 58, letterSpacing: -2.5, fontWeight: "800", marginBottom: 6, color: colour.onNoir }}>
                    R {Math.round(companyTax).toLocaleString("en-ZA")}
                  </Text>
                ) : turnoverHero ? (
                  <Text style={{ fontSize: 56, lineHeight: 58, letterSpacing: -2.5, fontWeight: "800", marginBottom: 6, color: colour.onNoir }}>
                    R {Math.round(turnoverHero.tax).toLocaleString("en-ZA")}
                  </Text>
                ) : taxLiability ? (
                  <Text style={{
                    fontSize: 56, lineHeight: 58, letterSpacing: -2.5, fontWeight: "800", marginBottom: 6,
                    color: taxLiability.final_liability > 0
                      ? (phase2 ? colour.onNoir : colour.danger)
                      : taxLiability.final_liability < 0
                        ? colour.brandTeal
                        : colour.onNoir,
                  }}>
                    R {Math.round(Math.abs(taxLiability.final_liability)).toLocaleString("en-ZA")}
                  </Text>
                ) : (
                  <Text style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.5, fontWeight: "800", color: colour.onNoir, marginBottom: 6 }}>
                    Add your info to see what you owe or get back
                  </Text>
                )}

                {isCompany && companyCt && (
                  <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "500", marginBottom: 14 }}>
                    {companyCt.basis}
                  </Text>
                )}

                {turnoverHero && !isCompany && (
                  <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "500", marginBottom: 14 }}>
                    {`On sales of R ${Math.round(turnoverHero.sales).toLocaleString("en-ZA")}`}
                  </Text>
                )}

                {phase2 && taxLiability && !isCompany && !turnoverHero && (
                  <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "500", marginBottom: 14 }}>
                    {`Worked out from your records for ${activeTaxYear}`}
                  </Text>
                )}

                {!taxLiability && !isCompany && !turnoverHero && (
                  <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "400", marginBottom: 20, opacity: 0.7 }}>
                    {`tap to enter your income, rebates & tax paid · ${activeTaxYear}`}
                  </Text>
                )}
              </TouchableOpacity>

              <View style={{
                flexDirection: "row", paddingTop: 16,
                borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.10)",
              }}>
                <TouchableOpacity
                  style={{ flex: 1 }}
                  activeOpacity={0.75}
                  onPress={() => router.push("/income-history" as any)}
                >
                  <Text style={{ fontSize: 11, color: colour.onNoir2, fontWeight: "500", marginBottom: 6 }}>
                    {isEmployee ? "Salary" : "Income"}
                  </Text>
                  <Text style={{ fontSize: 18, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.5 }}>
                    {formatZAR(isEmployee ? salary : totalIncome)}
                  </Text>
                </TouchableOpacity>
                <View style={{ width: 1, backgroundColor: "rgba(255,255,255,0.10)" }} />
                <TouchableOpacity
                  style={{ flex: 1, paddingLeft: 16 }}
                  activeOpacity={0.75}
                  onPress={() => router.push((isEmployee ? "/my-irp5s" : "/expense-history") as any)}
                >
                  <Text style={{ fontSize: 11, color: colour.onNoir2, fontWeight: "500", marginBottom: 6 }}>
                    {isEmployee ? "Tax paid (PAYE)" : "Expenses"}
                  </Text>
                  <Text style={{ fontSize: 18, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.5 }}>
                    {formatZAR(isEmployee ? payePaid : totalExpenses)}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* ── Shortcut row ── */}
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              <TouchableOpacity
                onPress={onAddIncome}
                style={{
                  flex: 1, backgroundColor: colour.white, borderRadius: radius.md,
                  padding: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: colour.borderLight,
                  flexDirection: "row", alignItems: "center", gap: 10, ...cardShadow,
                }}
              >
                <View style={{
                  width: 28, height: 28, borderRadius: 8,
                  backgroundColor: "transparent", alignItems: "center", justifyContent: "center",
                }}>
                  <IconSymbol name="arrow.down.left" size={15} color={colour.text} weight="semibold" />
                </View>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>Add income</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.push("/(tabs)/add-expense")}
                style={{
                  flex: 1, backgroundColor: colour.white, borderRadius: radius.md,
                  padding: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: colour.borderLight,
                  flexDirection: "row", alignItems: "center", gap: 10, ...cardShadow,
                }}
              >
                <View style={{
                  width: 28, height: 28, borderRadius: 8,
                  backgroundColor: "transparent", alignItems: "center", justifyContent: "center",
                }}>
                  <IconSymbol name="arrow.up.right" size={15} color={colour.accentDeep} weight="semibold" />
                </View>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>Add expense</Text>
              </TouchableOpacity>
            </View>

            {/* ── Scan CTA banner ── */}
            <TouchableOpacity
              onPress={() => router.push("/scan-receipt-camera" as any)}
              style={{
                backgroundColor: colour.primary, borderRadius: radius.lg,
                paddingVertical: 28, paddingHorizontal: 18, flexDirection: "row",
                alignItems: "center", gap: 16, marginBottom: 14, overflow: "hidden",
              }}
            >
              <View style={{
                position: "absolute", width: 180, height: 180, borderRadius: 90,
                backgroundColor: "rgba(255,255,255,0.12)", top: -70, right: -50,
              }} />
              {/* Receipt illustration */}
              <View style={{
                width: 60, height: 64, alignItems: "center", justifyContent: "center",
              }}>
                {/* Receipt body */}
                <View style={{
                  width: 38, height: 48, backgroundColor: "rgba(255,255,255,0.95)",
                  borderRadius: 5, justifyContent: "center", alignItems: "center",
                  paddingHorizontal: 5,
                }}>
                  {/* Receipt lines */}
                  <View style={{ width: "80%", height: 2.5, backgroundColor: "rgba(107,106,216,0.4)", borderRadius: 2, marginBottom: 4 }} />
                  <View style={{ width: "60%", height: 2.5, backgroundColor: "rgba(107,106,216,0.25)", borderRadius: 2, marginBottom: 4 }} />
                  <View style={{ width: "80%", height: 2.5, backgroundColor: "rgba(107,106,216,0.25)", borderRadius: 2, marginBottom: 4 }} />
                  <View style={{ width: "50%", height: 2.5, backgroundColor: "rgba(107,106,216,0.4)", borderRadius: 2 }} />
                </View>
                {/* Scan corner brackets */}
                {/* top-left */}
                <View style={{ position: "absolute", top: 0, left: 2, width: 10, height: 10, borderTopWidth: 2.5, borderLeftWidth: 2.5, borderColor: colour.white, borderTopLeftRadius: 3 }} />
                {/* top-right */}
                <View style={{ position: "absolute", top: 0, right: 2, width: 10, height: 10, borderTopWidth: 2.5, borderRightWidth: 2.5, borderColor: colour.white, borderTopRightRadius: 3 }} />
                {/* bottom-left */}
                <View style={{ position: "absolute", bottom: 0, left: 2, width: 10, height: 10, borderBottomWidth: 2.5, borderLeftWidth: 2.5, borderColor: colour.white, borderBottomLeftRadius: 3 }} />
                {/* bottom-right */}
                <View style={{ position: "absolute", bottom: 0, right: 2, width: 10, height: 10, borderBottomWidth: 2.5, borderRightWidth: 2.5, borderColor: colour.white, borderBottomRightRadius: 3 }} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                  Scan a receipt
                </Text>
                <Text style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", marginTop: 4, fontWeight: "500" }}>
                  Auto-filled in 2 seconds
                </Text>
              </View>
              <View style={{
                width: 34, height: 34, borderRadius: 17,
                backgroundColor: "rgba(255,255,255,0.20)", alignItems: "center", justifyContent: "center",
              }}>
                <Text style={{ color: colour.onNoir, fontSize: 18 }}>›</Text>
              </View>
            </TouchableOpacity>

            {/* ── Next SARS date (Phase 2, F14) ── */}
            {phase2 && !isCompany && <NextSarsDateCard dates={sarsDates} />}

            {/* ── Phase 2, part 4: invites and company claims for staff ── */}
            {phase2 && !isCompany && <MemberHome />}

            {/* ── Employee Home (Phase 2, B3): their own cards in place of
                 Recent and the business ITR12 card ── */}
            {isCompany && sbc ? (<>
              <CompanyCards
                sbc={sbc}
                vatRegistered={!!company?.vat_number}
                vatOwed={companyFig?.vatOwed ?? null}
                empty={totalIncome === 0 && totalExpenses === 0}
                onSbc={() => router.push("/sbc-check" as any)}
                onVat={() => router.push("/vat-summary" as any)}
                onDetails={() => router.push("/company-details" as any)}
                onScan={() => router.push("/scan-receipt-camera" as any)}
              />
              <CompanyTeamTiles company={company!} />
              <NextSarsDateCard dates={sarsDates} />
            </>) : isEmployee ? (
              <EmployeeCards
                irp5Count={irp5ThisYear}
                onIRP5s={() => router.push("/my-irp5s" as any)}
                onAddIRP5={() => router.push("/add-irp5-income" as any)}
                onDeductions={() => router.push((employeeScreens ? "/deductions" : "/tax-liability-inputs") as any)}
                travel={travelCard}
                onTravelCheck={() => router.push("/travel-check" as any)}
                onTravelClaim={() => router.push("/travel-claim" as any)}
                sideIncome={sideIncomeOn ? sideIncome : null}
                onSideIncome={() => router.push("/income-history" as any)}
              />
            ) : (<>

            {/* ── Recent activity ── */}
            <View style={{
              flexDirection: "row", justifyContent: "space-between",
              alignItems: "baseline", marginBottom: 8, marginHorizontal: 2,
            }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: colour.text, letterSpacing: -0.2 }}>
                Recent
              </Text>
              <TouchableOpacity onPress={() => router.push((isEnabled("phase2_breaks") && !isCompany ? "/recent-activity-feed" : "/expense-history") as any)}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: colour.primary }}>See all</Text>
              </TouchableOpacity>
            </View>

            {recentActivity.length === 0 ? (
              <View style={{
                backgroundColor: colour.white, borderRadius: radius.md,
                borderWidth: 1, borderColor: colour.borderLight,
                padding: 24, alignItems: "center",
              }}>
                <IconSymbol name="doc.text.fill" size={28} color={colour.textHint} style={{ marginBottom: 8 } as any} />
                <Text style={{ ...typography.bodyS, color: colour.textSub, textAlign: "center" }}>
                  No activity yet.{"\n"}Add your first expense or income to get started.
                </Text>
              </View>
            ) : (
              recentActivity.map((item) => (
                <TouchableOpacity
                  key={`${item.type}-${item.id}`}
                  onPress={() => router.push(
                    item.type === 'income'
                      ? `/income-detail?id=${item.id}` as any
                      : `/expense-detail?id=${item.id}` as any
                  )}
                  style={{
                    backgroundColor: colour.white, borderRadius: radius.md,
                    borderWidth: 1, borderColor: colour.borderLight,
                    padding: 10, paddingHorizontal: 12,
                    flexDirection: "row", alignItems: "center", gap: 10,
                    marginBottom: 7, ...cardShadow,
                  }}
                >
                  <View style={{
                    width: 32, height: 32, borderRadius: 10,
                    backgroundColor: colour.surface1,
                    alignItems: "center", justifyContent: "center",
                  }}>
                    {item.type === 'income' ? (
                      <IconSymbol name="arrow.down.circle.fill" size={16} color={colour.text} />
                    ) : (
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colour.textMid }}>
                        {item.sublabel?.charAt(0)?.toUpperCase() ?? "?"}
                      </Text>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
                      {item.label}
                    </Text>
                    <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 1, fontWeight: "500" }}>
                      {item.type === 'income' ? "Income" : item.sublabel} · {formatDate(item.date)}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 13, fontWeight: "700", color: colour.text }}>
                      {item.type === 'income' ? "+" : ""}{formatZAR(item.amount)}
                    </Text>
                    {item.type === 'expense' && item.isDeductible && (
                      <Text style={{ fontSize: 11, color: colour.textSecondary, fontWeight: "500", marginTop: 1 }}>
                        deductible
                      </Text>
                    )}
                    {item.type === 'income' && (
                      <Text style={{ fontSize: 11, color: colour.textSecondary, fontWeight: "500", marginTop: 1 }}>
                        income
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              ))
            )}

            {/* ── ITR12 Filing Season ── */}
            <TouchableOpacity
              onPress={() => router.push("/itr12-export-setup")}
              activeOpacity={0.85}
              style={{
                backgroundColor: colour.noir, borderRadius: radius.lg,
                padding: 16, paddingHorizontal: 18,
                flexDirection: "row", alignItems: "center", gap: 14,
                marginTop: space.md, overflow: "hidden",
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
                <IconSymbol name="doc.text.fill" size={20} color={colour.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
                  ITR12 filing season
                </Text>
                <Text style={{ fontSize: 11, color: colour.onNoir2, marginTop: 2 }}>
                  {activeTaxYear} · Prepare your SARS-ready export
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
            </>)}
          </>
        )}
      </ScrollView>

      <WorkspaceSwitcher
        visible={switcherOpen}
        companies={companies}
        activeId={company?.id ?? null}
        onPick={(id) => { setSwitcherOpen(false); switchWorkspace(id); }}
        onAdd={() => { setSwitcherOpen(false); router.push("/company-setup" as any); }}
        onClose={() => setSwitcherOpen(false)}
      />

      <ConfirmModal
        visible={askIncomeKind}
        icon="arrow.down.left"
        title="What kind of income is it?"
        message="Your salary comes on your IRP5. Money you earn outside your job, like freelance work or rent, is side income."
        confirmLabel="Side income"
        cancelLabel="Salary on my IRP5"
        onConfirm={chooseSideIncome}
        onCancel={() => {
          setAskIncomeKind(false);
          router.push("/add-irp5-income" as any);
        }}
        onDismiss={() => setAskIncomeKind(false)}
      />

      {duePopup && (() => {
        const content = getPopupContent(duePopup, billingIssueDetectedAt, incomeVatCheckCount);
        if (!content) return null;
        return (
          <AnnouncementModal
            visible
            icon={content.icon}
            iconColour={content.iconColour}
            eyebrow={content.eyebrow}
            title={content.title}
            subtitle={content.subtitle}
            primaryLabel={content.primaryLabel}
            onPrimary={handlePopupPrimary}
            secondaryLabel="Remind me later"
            onClose={dismissPopup}
          >
            {content.rows.length > 0 ? <PeriodCard rows={content.rows} /> : null}
          </AnnouncementModal>
        );
      })()}
    </SafeAreaView>
  );
}
