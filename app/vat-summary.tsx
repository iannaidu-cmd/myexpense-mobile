import { DateRow } from "@/components/DateRow";
import { InfoBanner } from "@/components/InfoBanner";
import { GroupRow, GroupTotal, SectionCard } from "@/components/MXSection";
import { SuccessModal } from "@/components/SuccessModal";
import { useNotice } from "@/components/useNotice";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { taxYearForDate, VAT_RATE } from "@/lib/taxRules";
import {
  isInRange,
  lastFinishedVatPeriod,
  monthContaining,
  rangeLabel,
  shiftVatPeriod,
  taxYearRange,
  taxYearsInRange,
  vatPeriodLabel,
  type DateRange,
  type VatCategory,
} from "@/lib/vatPeriod";
import { localISODate } from "@/lib/dateInput";
import {
  claimableInputVat,
  countsTowardVatTurnover,
  incomeExVat,
  incomeVat,
  VAT_COMPULSORY_THRESHOLD,
  VAT_VOLUNTARY_THRESHOLD,
  vatNeedsReview,
} from "@/lib/vat";
import { validateVATNumber } from "@/lib/validation";
import { shareCsvFile } from "@/services/csvExportService";
import { assetService } from "@/services/assetService";
import { vehicleLabel, vehicleService } from "@/services/vehicleService";
import { shareVat201PDF } from "@/services/vat201Service";
import { expenseService } from "@/services/expenseService";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { withLogbookShare, type VehicleLogbook } from "@/lib/vehicleClaim";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useCompanyStore } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space, typography } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import { isEnabled } from "@/lib/featureFlags";
import { useAppForeground } from "@/hooks/use-app-foreground";
import React, { useCallback, useMemo, useState } from "react";
import {
    ActivityIndicator,

    ScrollView,
    StatusBar,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const fmt = (n: number) =>
  `R ${Number(n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function csvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n"))
    return `"${str.replace(/"/g, '""')}"`;
  return str;
}

// No "quarter" option: SARS VAT returns run in two-month periods (Category
// A/B), not calendar quarters, so a quarter total matched no real return.
// "vatPeriod" steps through those two-month periods (lib/vatPeriod.ts);
// "custom" is any From/To range.
type Period = "month" | "vatPeriod" | "custom" | "year";

// Custom dates start on the last two full months: the usual return window.
function defaultCustomRange(): DateRange {
  const now = new Date();
  return {
    start: localISODate(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
    end: localISODate(new Date(now.getFullYear(), now.getMonth(), 0)),
  };
}

const VAT_CATEGORY_OPTIONS: { value: VatCategory; months: string; label: string }[] = [
  { value: "B", months: "Jan–Feb, Mar–Apr …", label: "Category B" },
  { value: "A", months: "Dec–Jan, Feb–Mar …", label: "Category A" },
];

export default function VATSummaryScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { notice, showNotice } = useNotice();
  const [vatSaved, setVatSaved] = useState(false);
  const { activeTaxYear } = useExpenseStore();
  // C12: in a company workspace the VAT status is the company's, not the
  // owner's own (income and expenses already come from the open workspace).
  const company = useActiveCompany();
  const updateCompany = useCompanyStore((s) => s.update);
  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [expensesLoading, setExpensesLoading] = useState(true);
  // Income entries that include VAT (output tax), any date.
  const [vatIncome, setVatIncome] = useState<any[]>([]);
  // Company only (L5): every income entry, for the VAT201 worksheet's check
  // of income without VAT, and the company's assets, for any sold.
  const [allIncomeRows, setAllIncomeRows] = useState<any[]>([]);
  const [makingVat201, setMakingVat201] = useState(false);
  // null until the user taps a chip: then the default follows VAT status.
  const [period, setPeriod] = useState<Period | null>(null);
  const [vatCategory, setVatCategory] = useState<VatCategory | null>(null);
  // 0 = the last finished VAT period, -1 the one before, 1 the current one.
  const [vatPeriodOffset, setVatPeriodOffset] = useState(0);
  const [customRange, setCustomRange] = useState<DateRange>(defaultCustomRange);
  const [trailing12Revenue, setTrailing12Revenue] = useState(0);
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatNumber, setVatNumber] = useState("");
  // Name on a VAT-registered person's VAT201 worksheet.
  const [ownerName, setOwnerName] = useState("");
  const [savingVat, setSavingVat] = useState(false);

  // See lib/vat.ts for the source (R2.3 million from 1 April 2026).
  const VAT_THRESHOLD = VAT_COMPULSORY_THRESHOLD;
  const fmtRand = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;

  // Vehicle logbook per tax year: a VAT period can cross 1 March.
  const [logbooks, setLogbooks] = useState<Record<string, VehicleLogbook>>({});

  const now = new Date();
  const effectivePeriod: Period =
    period === "vatPeriod" && !vatRegistered
      ? "month"
      : period ?? (vatRegistered ? "vatPeriod" : "month");
  const today = localISODate(new Date());
  const range = useMemo((): DateRange | null => {
    const [y, m, d] = today.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    if (effectivePeriod === "month") return monthContaining(day);
    if (effectivePeriod === "vatPeriod")
      return vatCategory
        ? shiftVatPeriod(lastFinishedVatPeriod(vatCategory, day), vatPeriodOffset)
        : null;
    if (effectivePeriod === "custom") return customRange;
    return taxYearRange(activeTaxYear);
  }, [today, effectivePeriod, vatCategory, vatPeriodOffset, customRange, activeTaxYear]);
  const rangeStart = range?.start ?? null;
  const rangeEnd = range?.end ?? null;

  const loadData = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    try {
      const [allIncome, profile] = await Promise.all([
        incomeService.getIncome(user.id),
        profileService.getProfile(user.id),
      ]);
      setVatIncome(allIncome.filter((i) => incomeVat(i) > 0));
      if (company || isEnabled("phase2_breaks")) setAllIncomeRows(allIncome);
      setOwnerName(profile?.business_name || profile?.full_name || "");
      if (company) {
        // A company counts as VAT registered when it has a VAT number.
        setVatRegistered(!!company.vat_number);
        setVatNumber(company.vat_number ?? "");
        setVatCategory(company.vat_category ?? null);
      } else {
        setVatRegistered(profile?.vat_registered ?? false);
        setVatNumber(profile?.vat_number ?? "");
        setVatCategory(profile?.vat_category ?? null);
      }

      // Rolling 12-month business turnover for the VAT threshold. Salary and
      // other employment income aren't business turnover (VAT 404), and nor
      // is the app's automatic vehicle-sale row.
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 1);
      const cutoffStr = cutoff.toISOString().split("T")[0];
      const trailing = allIncome
        .filter((e) => e.date >= cutoffStr && countsTowardVatTurnover(e))
        .reduce((s, e) => s + incomeExVat(e), 0);
      setTrailing12Revenue(trailing);
    } catch (e) {
      console.error("VATSummary load error:", e);
    } finally {
      setLoading(false);
    }
  }, [user, company]);

  const loadExpenses = useCallback(async () => {
    if (!user || !rangeStart || !rangeEnd) {
      setExpenses([]);
      setExpensesLoading(false);
      return;
    }
    setExpensesLoading(true);
    try {
      const r = { start: rangeStart, end: rangeEnd };
      const years = taxYearsInRange(r);
      const [data, lbs] = await Promise.all([
        expenseService.getExpensesInRange(user.id, r.start, r.end),
        Promise.all(years.map((y) => loadVehicleLogbook(user.id, y))),
      ]);
      setLogbooks(Object.fromEntries(years.map((y, i) => [y, lbs[i]])));
      setExpenses(data.filter((e) => e.vat_amount && Number(e.vat_amount) > 0));
    } catch (e) {
      console.error("VATSummary expenses load error:", e);
    } finally {
      setExpensesLoading(false);
    }
  }, [user, rangeStart, rangeEnd]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );
  // Reloads on focus, and again whenever the period changes (new callback).
  useFocusEffect(
    useCallback(() => {
      loadExpenses();
    }, [loadExpenses]),
  );
  useAppForeground(() => {
    loadData();
    loadExpenses();
  });

  const handlePickCategory = async (category: VatCategory) => {
    setVatCategory(category);
    setVatPeriodOffset(0);
    if (!user) return;
    try {
      if (company) await updateCompany(company.id, { vat_category: category });
      else await profileService.updateProfile(user.id, { vat_category: category });
    } catch {
      showNotice({
        title: "Couldn't save your VAT months",
        message: "Please check your internet connection and try again.",
      });
    }
  };

  const handleSaveVatRegistration = async () => {
    if (!user) return;
    if (vatRegistered) {
      const vatError = validateVATNumber(vatNumber);
      if (vatError) {
        showNotice({ title: "Check your VAT number", message: vatError });
        return;
      }
    }
    setSavingVat(true);
    try {
      if (company) {
        await updateCompany(company.id, {
          vat_number: vatRegistered ? vatNumber.trim() : null,
          vat_category: vatRegistered ? vatCategory : null,
        });
      } else {
        await profileService.updateProfile(user.id, {
          vat_registered: vatRegistered,
          vat_number: vatRegistered ? vatNumber.trim() : null,
          vat_category: vatRegistered ? vatCategory : null,
        });
      }
      setVatSaved(true);
    } catch {
      showNotice({
        title: "Couldn't save your VAT details",
        message: "Please check your internet connection and try again.",
      });
    } finally {
      setSavingVat(false);
    }
  };

  const filtered = range ? expenses.filter((e) => isInRange(e.expense_date, range)) : [];
  const filteredIncome = range ? vatIncome.filter((i) => isInRange(i.date, range)) : [];
  // VAT charged on income (output tax). Only a vendor charges VAT.
  const outputVAT = vatRegistered ? filteredIncome.reduce((s, i) => s + incomeVat(i), 0) : 0;

  const totalVAT = filtered.reduce((s, e) => s + Number(e.vat_amount), 0);
  // Input tax can only be claimed back from SARS by a registered VAT vendor —
  // an unregistered user's VAT is just a cost, regardless of is_deductible.
  // Only the business share counts, and never entertainment (lib/vat.ts).
  // Vehicle running costs: only the logbook share of the VAT (lib/vehicleClaim.ts).
  const entryClaimable = (e: any) => {
    if (!vatRegistered) return 0;
    // The owner's own logbook never applies to the company's costs (as on
    // the company Home's VAT card).
    const logbook = company ? null : logbooks[e.tax_year ?? taxYearForDate(e.expense_date)];
    return claimableInputVat(logbook ? withLogbookShare(e, logbook) : e);
  };
  const claimableVAT = filtered.reduce((s, e) => s + entryClaimable(e), 0);
  const nonClaimable = totalVAT - claimableVAT;
  // Positive: pay SARS. Negative: SARS refunds the difference.
  const netVAT = outputVAT - claimableVAT;
  const isEntryClaimable = (e: any) => entryClaimable(e) > 0;
  // Older partly-business entries whose share wasn't saved (lib/vat.ts).
  const reviewCount = vatRegistered ? filtered.filter(vatNeedsReview).length : 0;

  const handleExport = async () => {
    try {
      if (!range) return;
      const periodLabel =
        effectivePeriod === "month"
          ? now.toLocaleDateString("en-ZA", { month: "long", year: "numeric" })
          : effectivePeriod === "vatPeriod"
            ? `VAT period ${vatPeriodLabel(range)}`
            : effectivePeriod === "custom"
              ? "Chosen dates"
              : `Tax year ${activeTaxYear}`;

      const header = [
        "Vendor", "Date", "Amount (ZAR)", "VAT paid (ZAR)", "VAT you can claim (ZAR)", "Category", "Check",
      ].join(",");

      const rows = filtered.map((e) =>
        [
          csvField(e.vendor),
          csvField(e.expense_date),
          csvField(Number(e.amount).toFixed(2)),
          csvField(Number(e.vat_amount).toFixed(2)),
          csvField(entryClaimable(e).toFixed(2)),
          csvField(e.category),
          csvField(vatRegistered && vatNeedsReview(e) ? "Saved before work-share was recorded: check the VAT" : ""),
        ].join(","),
      );

      // A total row: label in the first column, plain number in the second
      // (formatted rands like "R 1 234,56" would split across columns).
      const totalRow = (label: string, n: number) => `${csvField(label)},${n.toFixed(2)}`;

      const lines = [
        ...[
          "MyExpense VAT Report",
          `Period: ${periodLabel}`,
          `Dates: ${rangeLabel(range)}`,
          `Generated: ${now.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}`,
          vatRegistered
            ? `VAT vendor status: Registered${vatNumber ? ` (${vatNumber})` : ""}`
            : "VAT vendor status: Not registered. The VAT below is a cost, not something you can claim back.",
        ].map(csvField),
        "",
        header,
        ...rows,
        "",
        totalRow("Total VAT paid (ZAR)", totalVAT),
        totalRow("VAT you can claim back (ZAR)", claimableVAT),
        totalRow("VAT you can't claim back (ZAR)", nonClaimable),
        ...(vatRegistered
          ? [
              "",
              "VAT you charged on income",
              ["Source", "Date", "Amount received (ZAR)", "VAT charged (ZAR)", "Income without VAT (ZAR)"].join(","),
              ...filteredIncome.map((i) =>
                [
                  csvField(i.source),
                  csvField(i.date),
                  csvField(Number(i.amount).toFixed(2)),
                  csvField(incomeVat(i).toFixed(2)),
                  csvField(incomeExVat(i).toFixed(2)),
                ].join(","),
              ),
              "",
              totalRow("Total VAT charged (ZAR)", outputVAT),
              netVAT >= 0
                ? totalRow("VAT to pay SARS: charged minus claimable (ZAR)", netVAT)
                : totalRow("VAT SARS owes you: claimable minus charged (ZAR)", -netVAT),
            ]
          : []),
      ].join("\r\n");

      await shareCsvFile(
        "\uFEFF" + lines,
        `MyExpense_VAT_${range.start}_to_${range.end}.csv`,
        "MyExpense VAT report",
      );
    } catch {
      showNotice({ title: "Couldn't export your VAT report", message: "Please try again." });
    }
  };

  // L5: the company's VAT201 worksheet for the VAT period on screen.
  // Freelancers and sole proprietors who are VAT vendors get it too (phase2_breaks).
  const canVat201 = (!!company || isEnabled("phase2_breaks")) && vatRegistered && effectivePeriod === "vatPeriod" && !!vatCategory && !!range && vatPeriodOffset <= 0;
  const handleVat201 = async () => {
    if (!range || !user) return;
    setMakingVat201(true);
    try {
      const [assets, vehicles] = await Promise.all([
        (company ? assetService.list(company.id) : assetService.listPersonal(user.id)).catch(() => []),
        vehicleService.getVehicles(user.id),
      ]);
      await shareVat201PDF({
        companyName: company ? company.name : ownerName,
        vatNumber,
        period: range,
        periodLabel: vatPeriodLabel(range),
        income: allIncomeRows.filter((i) => isInRange(i.date, range)),
        expenses: filtered,
        vehicles: vehicles.map((v) => ({
          label: vehicleLabel(v),
          vehicleType: v.vehicleType,
          purchasePrice: v.purchasePrice,
          vatClaimed: v.vatClaimed,
          acquiredDate: v.acquiredDate,
        })),
        assetsSold: assets
          .filter((a) => a.sold_on && isInRange(a.sold_on, range) && a.sold_for != null)
          .map((a) => ({ name: a.name, sold_for: Number(a.sold_for), sold_on: a.sold_on! })),
        generatedOn: new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }),
      });
      showNotice({ title: "Your VAT201 figures are ready to type into eFiling." });
    } catch {
      showNotice({ title: "Couldn't make the VAT201 worksheet", message: "Please try again." });
    } finally {
      setMakingVat201(false);
    }
  };

  const periods: { key: Period; label: string }[] = [
    vatRegistered
      ? { key: "vatPeriod", label: "VAT period" }
      : { key: "month", label: "This month" },
    { key: "custom", label: "Pick dates" },
    { key: "year", label: "Tax year" },
  ];
  const needsCategory = effectivePeriod === "vatPeriod" && !vatCategory;

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title={company ? "VAT position" : "VAT summary"}
        subtitle={
          vatRegistered
            ? `VAT at ${(VAT_RATE * 100).toFixed(0)}% · Registered vendor${vatNumber ? ` · ${vatNumber}` : ""}`
            : `VAT at ${(VAT_RATE * 100).toFixed(0)}% · Not registered`
        }
        showBack
        backLabel={company ? "Home" : "Reports"}
      />

      <ScrollView
        style={{
          flex: 1,
          backgroundColor: colour.bgCard,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
        }}
        contentContainerStyle={{
          padding: space.lg,
          paddingBottom: space["4xl"],
        }}
      >
        {/* ── VAT registration ──────────────────────────────────────── */}
        <View
          style={{
            backgroundColor: colour.white,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colour.borderLight,
            padding: space.md,
            marginBottom: space.xl,
          }}
        >
          <Text
            style={{
              ...typography.captionM,
              color: colour.textHint,
              letterSpacing: 0.5,
              marginBottom: space.sm,
            }}
          >
            VAT registered vendor
          </Text>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            {[
              { label: "Not registered", value: false },
              { label: "Yes, registered", value: true },
            ].map((opt) => (
              <TouchableOpacity
                key={String(opt.value)}
                onPress={() => setVatRegistered(opt.value)}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: radius.md,
                  borderWidth: 1.5,
                  borderColor: vatRegistered === opt.value ? colour.text : colour.borderLight,
                  backgroundColor: vatRegistered === opt.value ? colour.text : colour.white,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: vatRegistered === opt.value ? colour.white : colour.textSub,
                  }}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {vatRegistered && (
            <View style={{ marginTop: space.md }}>
              <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginBottom: 4 }}>
                VAT registration number
              </Text>
              <TextInput
                value={vatNumber}
                onChangeText={setVatNumber}
                placeholder="e.g. 4123456789"
                placeholderTextColor={colour.textHint}
                keyboardType="numeric"
                maxLength={10}
                style={{ ...typography.bodyM, color: colour.text, paddingVertical: 4 }}
              />
              <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 4 }}>
                10 digits, starting with 4, as issued by SARS
              </Text>

              <Text style={{ ...typography.captionM, color: colour.textHint, letterSpacing: 0.5, marginTop: space.md, marginBottom: space.sm }}>
                Months your VAT returns cover
              </Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                {VAT_CATEGORY_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => { setVatCategory(opt.value); setVatPeriodOffset(0); }}
                    style={{
                      flex: 1,
                      paddingVertical: 8,
                      borderRadius: radius.md,
                      borderWidth: 1.5,
                      borderColor: vatCategory === opt.value ? colour.text : colour.borderLight,
                      backgroundColor: vatCategory === opt.value ? colour.text : colour.white,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: vatCategory === opt.value ? colour.white : colour.textSub }}>
                      {opt.months}
                    </Text>
                    <Text style={{ fontSize: 10, color: vatCategory === opt.value ? colour.onNoir2 : colour.textSub, marginTop: 2 }}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          <TouchableOpacity
            onPress={handleSaveVatRegistration}
            disabled={savingVat}
            style={{
              marginTop: space.md,
              height: 44,
              borderRadius: radius.pill,
              backgroundColor: colour.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {savingVat ? (
              <ActivityIndicator color={colour.onPrimary} size="small" />
            ) : (
              <Text style={{ ...typography.btnM, color: colour.onPrimary }}>Save</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ── VAT threshold tracker ─────────────────────────────────── */}
        {(() => {
          const pct = Math.min(trailing12Revenue / VAT_THRESHOLD, 1);
          const pctDisplay = Math.round((trailing12Revenue / VAT_THRESHOLD) * 100);
          const barColour =
            pctDisplay >= 95 ? colour.danger
            : pctDisplay >= 80 ? colour.warning
            : colour.brandTeal;
          const bgColour =
            pctDisplay >= 95 ? colour.dangerBg
            : pctDisplay >= 80 ? colour.warning + "38"
            : colour.brandTeal + "38";
          const remaining = VAT_THRESHOLD - trailing12Revenue;

          return (
            <View
              style={{
                backgroundColor: colour.noir,
                borderRadius: radius.md,
                padding: space.md,
                marginBottom: space.xl,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: colour.onNoir2, letterSpacing: 0.6 }}>
                  WHEN YOU MUST REGISTER FOR VAT
                </Text>
                <View style={{ backgroundColor: bgColour, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text style={{ fontSize: 10, fontWeight: "700", color: barColour }}>
                    {pctDisplay}%
                  </Text>
                </View>
              </View>

              <Text style={{ fontSize: 22, fontWeight: "800", color: colour.onNoir, letterSpacing: -0.5, marginBottom: 2 }}>
                {`R ${Math.round(trailing12Revenue).toLocaleString("en-ZA")}`}
              </Text>
              <Text style={{ fontSize: 11, color: colour.onNoir2, marginBottom: space.md }}>
                {`business income in the last 12 months, out of ${fmtRand(VAT_THRESHOLD)}`}
              </Text>

              <View style={{ height: 8, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 4, marginBottom: 8 }}>
                <View
                  style={{
                    width: `${pct * 100}%`,
                    height: 8,
                    backgroundColor: barColour,
                    borderRadius: 4,
                  }}
                />
              </View>

              <Text style={{ fontSize: 11, color: colour.onNoir2 }}>
                {trailing12Revenue >= VAT_THRESHOLD
                  ? `You're ${fmtRand(trailing12Revenue - VAT_THRESHOLD)} over the limit, so you must register for VAT.`
                  : pctDisplay >= 80
                    ? `${fmtRand(remaining)} to go before you must register for VAT. You're getting close.`
                    : `${fmtRand(remaining)} to go before you must register for VAT.`}
              </Text>
              <Text style={{ fontSize: 10, color: colour.onNoir2, marginTop: 4, opacity: 0.8 }}>
                Salary from a job doesn't count towards this.
              </Text>
              {isEnabled("phase2_breaks") && !company && !vatRegistered && (
                <Text
                  onPress={() => router.push("/sars-guide?id=vat" as any)}
                  accessibilityRole="link"
                  style={{ fontSize: 12.5, fontWeight: "700", color: colour.primary, marginTop: space.sm }}
                >
                  How to register for VAT
                </Text>
              )}
            </View>
          );
        })()}

        <View
          style={{
            flexDirection: "row",
            gap: space.sm,
            marginBottom: space.xl,
          }}
        >
          {periods.map((p) => (
            <TouchableOpacity
              key={p.key}
              onPress={() => setPeriod(p.key)}
              style={{
                flex: 1,
                height: 36,
                borderRadius: radius.pill,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor:
                  effectivePeriod === p.key ? colour.primary : "transparent",
                borderWidth: 1.5,
                borderColor: effectivePeriod === p.key ? colour.primary : colour.border,
              }}
            >
              <Text
                style={{
                  ...typography.btnM,
                  color:
                    effectivePeriod === p.key
                      ? colour.textOnPrimary
                      : colour.textSecondary,
                }}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {effectivePeriod === "vatPeriod" && vatCategory && range && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: -space.md,
              marginBottom: space.xl,
            }}
          >
            <TouchableOpacity
              onPress={() => setVatPeriodOffset((o) => o - 1)}
              accessibilityLabel="Previous VAT period"
              hitSlop={12}
              style={{ padding: space.sm }}
            >
              <IconSymbol name="chevron.left" size={20} color={colour.primary} />
            </TouchableOpacity>
            <View style={{ alignItems: "center" }}>
              <Text style={{ ...typography.labelM, color: colour.textPrimary }}>
                {vatPeriodLabel(range)}
              </Text>
              <Text style={{ ...typography.caption, color: colour.textSecondary }}>
                {vatPeriodOffset >= 1 ? "Still running" : rangeLabel(range)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setVatPeriodOffset((o) => o + 1)}
              disabled={vatPeriodOffset >= 1}
              accessibilityLabel="Next VAT period"
              hitSlop={12}
              style={{ padding: space.sm, opacity: vatPeriodOffset >= 1 ? 0.3 : 1 }}
            >
              <IconSymbol name="chevron.right" size={20} color={colour.primary} />
            </TouchableOpacity>
          </View>
        )}

        {needsCategory && (
          <SectionCard
            title="Which months do your VAT returns cover?"
            subtitle="Check a VAT return or letter from SARS. You can change this later."
            style={{ marginTop: -space.md, marginBottom: space.xl }}
          >
            <View style={{ flexDirection: "row", gap: space.sm }}>
              {VAT_CATEGORY_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => handlePickCategory(opt.value)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: radius.md,
                    borderWidth: 1.5,
                    borderColor: colour.borderLight,
                    backgroundColor: colour.white,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: colour.text }}>{opt.months}</Text>
                  <Text style={{ fontSize: 10, color: colour.textSub, marginTop: 2 }}>{opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </SectionCard>
        )}

        {effectivePeriod === "custom" && (
          <View style={{ flexDirection: "row", gap: space.sm, marginTop: -space.md, marginBottom: space.xl }}>
            <DateRow
              label="From"
              value={customRange.start}
              onChange={(iso) => setCustomRange((r) => ({ start: iso > r.end ? r.end : iso, end: r.end }))}
            />
            <DateRow
              label="To"
              value={customRange.end}
              onChange={(iso) => setCustomRange((r) => ({ start: r.start, end: iso < r.start ? r.start : iso }))}
            />
          </View>
        )}

        {needsCategory ? null : loading || expensesLoading ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                gap: space.md,
                marginBottom: space.xl,
              }}
            >
              <View
                style={{
                  flex: 1,
                  backgroundColor: colour.white,
                  borderRadius: radius.md,
                  padding: space.md,
                  borderWidth: 1,
                  borderColor: colour.border,
                }}
              >
                <Text
                  style={{ ...typography.caption, color: colour.textSecondary }}
                >
                  Total VAT paid
                </Text>
                <Text
                  style={{
                    ...typography.amountS,
                    color: colour.textPrimary,
                    marginTop: 2,
                  }}
                >
                  {fmt(totalVAT)}
                </Text>
              </View>
              <View
                style={{
                  flex: 1,
                  backgroundColor: colour.white,
                  borderRadius: radius.md,
                  padding: space.md,
                  borderWidth: 1,
                  borderColor: colour.border,
                }}
              >
                <Text
                  style={{ ...typography.caption, color: colour.textSecondary }}
                >
                  VAT claimable
                </Text>
                <Text
                  style={{
                    ...typography.amountS,
                    color: colour.textPrimary,
                    marginTop: 2,
                  }}
                >
                  {fmt(claimableVAT)}
                </Text>
              </View>
            </View>

            {nonClaimable > 0 && (
              <View
                style={{
                  backgroundColor: colour.white,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colour.border,
                  padding: space.md,
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: space.xl,
                }}
              >
                <View style={{ flex: 1, marginRight: space.md }}>
                  <Text style={{ ...typography.labelM, color: colour.text }}>
                    VAT you can't claim back
                  </Text>
                  <Text
                    style={{ ...typography.caption, color: colour.textSecondary }}
                  >
                    Personal costs, the personal part of mixed costs, and entertainment
                  </Text>
                </View>
                <Text style={{ ...typography.amountS, color: colour.text }}>
                  {fmt(nonClaimable)}
                </Text>
              </View>
            )}

            {vatRegistered && (
              <SectionCard
                title="VAT charged and claimed"
                subtitle="VAT returns are usually every two months. Use the dates on your return, not these totals alone."
                style={{ marginBottom: space.xl }}
              >
                <View>
                  <GroupRow label="VAT you charged on income" value={fmt(outputVAT)} />
                  <GroupRow label="VAT you can claim back" value={fmt(claimableVAT)} last />
                </View>
                <GroupTotal
                  label={company
                    ? netVAT >= 0 ? "VAT you owe SARS" : "SARS owes you VAT"
                    : netVAT >= 0 ? "VAT to pay SARS" : "SARS owes you"}
                  value={fmt(Math.abs(netVAT))}
                  accent={netVAT < 0}
                />
                {filteredIncome.length === 0 && (
                  <Text style={{ ...typography.hintText, color: colour.textSub }}>
                    No income with VAT for this period. When you add income, switch on Includes VAT for payments where you charged VAT.
                  </Text>
                )}
              </SectionCard>
            )}

            {vatRegistered ? (
              <InfoBanner
                icon="checkmark.seal.fill"
                title="Registered VAT vendor"
                body={company ? `The company can claim back the VAT on its business costs. It can never claim VAT on entertainment or on buying a car.${vatNumber ? ` VAT number: ${vatNumber}.` : ""}` : `You can claim back the VAT on your work costs. For costs that are partly personal (like your phone or car), you can only claim the work part. You can never claim VAT on entertainment or on buying a car.${vatNumber ? ` VAT number: ${vatNumber}.` : ""}`}
                style={{ marginBottom: space.xl }}
              />
            ) : (
              <InfoBanner
                icon="percent"
                title="Not VAT registered"
                body={company ? `The company can't claim back any of this VAT until it's registered. It's shown as a cost, not a refund. A company can choose to register once its income is over ${fmtRand(VAT_VOLUNTARY_THRESHOLD)} a year, and must register once it's over ${fmtRand(VAT_COMPULSORY_THRESHOLD)}. Change the status above once it's registered.` : `You can't claim back any of this VAT until you're registered. It's shown as a cost, not a refund. You can choose to register once your business income is over ${fmtRand(VAT_VOLUNTARY_THRESHOLD)} a year, and you must register once it's over ${fmtRand(VAT_COMPULSORY_THRESHOLD)}. Change your status above once you're registered.`}
                style={{ marginBottom: space.xl }}
              />
            )}

            {reviewCount > 0 && (
              <InfoBanner
                icon="exclamationmark.triangle.fill"
                title={`Check ${reviewCount} older entr${reviewCount === 1 ? "y" : "ies"}`}
                body="These were saved before MyExpense kept track of the work part of mixed costs, like a phone or car. We're showing all of their VAT as claimable, but you can only claim the work part. Check them before you do your VAT return."
                style={{ marginBottom: space.xl }}
              />
            )}

            <Text
              style={{
                ...typography.labelM,
                color: colour.textSecondary,
                marginBottom: space.sm,
              }}
            >
              VAT breakdown
            </Text>

            {filtered.length === 0 ? (
              <View
                style={{ alignItems: "center", paddingVertical: space["3xl"] }}
              >
                <IconSymbol name="doc.text.fill" size={36} color={colour.textHint} style={{ marginBottom: space.sm } as any} />
                <Text style={{ ...typography.h4, color: colour.textPrimary }}>
                  No VAT records
                </Text>
                <Text
                  style={{
                    ...typography.bodyS,
                    color: colour.textSecondary,
                    textAlign: "center",
                    marginTop: space.xs,
                  }}
                >
                  Add VAT amounts when capturing expenses to see them here
                </Text>
              </View>
            ) : (
              filtered.map((entry) => (
                <View
                  key={entry.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.border,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        ...typography.labelM,
                        color: colour.textPrimary,
                      }}
                    >
                      {entry.vendor}
                    </Text>
                    <Text
                      style={{
                        ...typography.caption,
                        color: colour.textSecondary,
                      }}
                    >
                      {entry.category} · {formatDate(entry.expense_date)}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text
                      style={{
                        ...typography.amountS,
                        color: colour.textPrimary,
                      }}
                    >
                      {fmt(entry.vat_amount)}
                    </Text>
                    {isEntryClaimable(entry) && entryClaimable(entry) < Number(entry.vat_amount) - 0.005 && (
                      <Text style={{ ...typography.micro, color: colour.textSecondary }}>
                        claim {fmt(entryClaimable(entry))}
                      </Text>
                    )}
                    <View
                      style={{
                        backgroundColor: isEntryClaimable(entry)
                          ? colour.brandTeal + "2E"
                          : colour.dangerBg,
                        borderRadius: radius.full,
                        paddingHorizontal: space.xs,
                        paddingVertical: 2,
                        marginTop: 2,
                      }}
                    >
                      <Text
                        style={{
                          ...typography.micro,
                          color: isEntryClaimable(entry)
                            ? colour.text
                            : colour.danger,
                          fontWeight: "600",
                        }}
                      >
                        {vatRegistered && vatNeedsReview(entry)
                          ? "Check this"
                          : isEntryClaimable(entry)
                            ? "You can claim"
                            : "Can't claim"}
                      </Text>
                    </View>
                  </View>
                </View>
              ))
            )}

            {canVat201 && (
              <TouchableOpacity
                onPress={handleVat201}
                disabled={makingVat201}
                accessibilityRole="button"
                style={{
                  marginTop: space.xl,
                  borderRadius: radius.pill,
                  backgroundColor: colour.primary,
                  height: 52,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: makingVat201 ? 0.6 : 1,
                }}
              >
                <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>
                  {makingVat201 ? "Making the worksheet..." : "Get my VAT201 figures"}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={handleExport}
              style={{
                marginTop: space.xl,
                borderRadius: radius.pill,
                borderWidth: 1.5,
                borderColor: colour.primary,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ ...typography.btnL, color: colour.primary }}>
                Export VAT report
              </Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
      <MXTabBar />

      {notice}
      <SuccessModal
        visible={vatSaved}
        title="VAT details saved"
        message={vatRegistered ? "We'll now show the VAT you can claim back." : "We'll treat the VAT you pay as a cost."}
        primaryLabel="Done"
        onPrimary={() => setVatSaved(false)}
      />
    </SafeAreaView>
  );
}
