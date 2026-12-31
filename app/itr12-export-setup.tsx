import { trackFunnel } from "@/services/funnelService";
import { showNotice } from "@/components/NoticeHost";
import { InfoBanner } from "@/components/InfoBanner";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import { exportExpensesCSV } from "@/services/csvExportService";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { logItr12Export } from "@/services/itr12ExportService";
import { profileService } from "@/services/profileService";
import { generateITR12PDF } from "@/services/pdfExportService";
import { isEnabled } from "@/lib/featureFlags";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { estimateTaxSaving } from "@/lib/taxRules";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space, typography } from "@/tokens";
import { TAX_YEARS } from "@/types/database";
import { useFocusEffect, useRouter } from "expo-router";
import { useAppForeground } from "@/hooks/use-app-foreground";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

function ToggleRow({
  label,
  sub,
  value,
  onToggle,
}: {
  label: string;
  sub: string;
  value: boolean;
  onToggle: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: space.md,
        paddingVertical: 13,
        borderBottomWidth: 1,
        borderBottomColor: colour.borderLight,
        backgroundColor: colour.white,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: colour.text }}>
          {label}
        </Text>
        <Text style={{ fontSize: 12, color: colour.textSub, marginTop: 2 }}>
          {sub}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onToggle}
        trackColor={{ false: colour.border, true: colour.accent }}
        thumbColor={colour.white}
      />
    </View>
  );
}

const YEARS = TAX_YEARS;
const FORMATS = [
  { key: "pdf",  label: "PDF report",      icon: "doc.text.fill"         },
  { key: "csv",  label: "CSV spreadsheet", icon: "chart.bar.fill"        },
  { key: "both", label: "Both",            icon: "tray.and.arrow.up.fill" },
] as const;
type FormatKey = "pdf" | "csv" | "both";

const fmt = (n: number) =>
  `R ${Number(n).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;


export default function ITR12ExportSetupScreen() {
  const router = useRouter();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();
  const [premiumChecked, setPremiumChecked] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);
  const [exportLimitReached, setExportLimitReached] = useState(false);

  // Refresh premium status on mount before deciding free-tier access.
  // This handles the case where fetchPremiumStatus failed silently on init.
  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);

  // Enforce the shared free-use cap once premium status is known. One
  // successful export (any format) is one use, logged to itr12_export_log.
  // Fails open on a count-check error — a network blip shouldn't block an export.
  useEffect(() => {
    if (!premiumChecked || !user || isPremium) return;
    countFreeUses(user.id)
      .then((count) => {
        if (count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "itr12_export", limit: FREE_USE_LIMIT, count });
          setExportLimitReached(true);
        }
      })
      .catch(() => {})
      .finally(() => setFreeCountChecked(true));
  }, [premiumChecked, isPremium, user]);
  // Premium users are ready as soon as we know they're premium; free users
  // once their use count is in. Sticky once open (set during render, not in
  // an effect), so a premium status change mid-session can't pull the screen
  // back to the spinner or, on mileage, stop a trip in progress.
  const [exportGateReady, setExportGateReady] = useState(false);
  if (!exportGateReady && premiumChecked && !!user && (isPremium || freeCountChecked)) {
    setExportGateReady(true);
  }

  const [totalDeductions, setTotalDeductions] = useState(0);
  const [totalExpenses,   setTotalExpenses]   = useState(0);
  const [totalIncome,     setTotalIncome]     = useState(0);
  const [receiptCount,    setReceiptCount]    = useState(0);
  const [categoryCount,   setCategoryCount]   = useState(0);
  const [taxYear,         setTaxYear]         = useState(() => activeTaxYear);
  // F3: SARS's turnover tax registration date, from the profile.
  const [registeredOn,    setRegisteredOn]    = useState<string | null>(null);
  const onTurnover = isEnabled("phase2_breaks") && onTurnoverTaxFor(registeredOn, taxYear);
  const [includeVAT,      setIncludeVAT]      = useState(false);
  const [includePersonal, setIncludePersonal] = useState(false);
  const [summaryOnly,     setSummaryOnly]     = useState(false);
  const [format,          setFormat]          = useState<FormatKey>("pdf");
  const [exporting,       setExporting]       = useState(false);
  const [loading,         setLoading]         = useState(false);

  const userId = user?.id;
  const loadData = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    // Cleared in finally — otherwise the timer still fires after a successful
    // load and rejects a promise nobody awaits (Sentry REACT-NATIVE-M).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Request timed out")), 20_000);
    });
    try {
      const [totals, byCategory, expenses, incomeTotals] = await Promise.race([
        (async () => {
          const profile = await profileService.getProfile(userId);
          const vatRegistered = profile?.vat_registered ?? false;
          setRegisteredOn(profile?.turnover_tax_registered_on ?? null);
          return Promise.all([
            expenseService.getTotals(userId, taxYear, vatRegistered),
            expenseService.getByCategory(userId, taxYear, vatRegistered),
            expenseService.getExpenses(userId, taxYear),
            incomeService.getTotals(userId, taxYear),
          ]);
        })(),
        timeout,
      ]);
      setTotalDeductions(totals.totalDeductions);
      setTotalExpenses(totals.totalExpenses);
      setTotalIncome(incomeTotals.totalIncome);
      setCategoryCount(
        // "Personal / Other" is the NON_DEDUCTIBLE_LABEL from categories.ts — exclude from count
        Object.keys(byCategory).filter((k) => k !== "Personal / Other").length,
      );
      setReceiptCount(expenses.filter((e) => e.receipt_url).length);
    } catch (e) {
      console.warn("ITR12Export load error:", e);
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, [userId, taxYear]);

  // Fires on mount, on refocus, and whenever loadData changes while focused
  // (user signs in / tax year changes). A separate mount-time useEffect used
  // to duplicate this and send every query twice.
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );
  useAppForeground(loadData);

  const handleExport = async () => {
    if (!user) return;
    if (totalExpenses === 0) {
      showNotice({ title: "No expenses yet", message: "Add some expenses first, then export them.", tone: "info" });
      return;
    }
    // Re-count at export time: the mount check runs once, so exporting again
    // without leaving this screen could otherwise go past the cap. Fails open
    // on a count error.
    if (!isPremium) {
      const count = await countFreeUses(user.id).catch(() => null);
      if (count !== null && count >= FREE_USE_LIMIT) {
        trackFunnel("limit_reached", { feature: "itr12_export", limit: FREE_USE_LIMIT, count });
        setExportLimitReached(true);
        return;
      }
    }
    setExporting(true);
    try {
      if (format === "pdf" || format === "both") {
        await generateITR12PDF({
          userId: user.id,
          taxYear,
          includeVAT,
          includePersonal,
          summaryOnly,
          turnoverTax: onTurnover,
        });
      }
      if (format === "csv" || format === "both") {
        await exportExpensesCSV({
          userId: user.id,
          taxYear,
          includePersonal,
        });
      }
      await logItr12Export(user.id).catch((e) => console.warn("logItr12Export failed:", e.message));
    } catch {
      showNotice({ title: "Couldn't create your export", message: "Please check your internet connection and try again." });
    } finally {
      setExporting(false);
    }
  };

  if (!exportGateReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colour.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colour.primary} size="large" />
      </View>
    );
  }

  if (exportLimitReached) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Export setup" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Text style={{ ...typography.bodyM, fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12, textAlign: "center" }}>
            {FREE_USES_DONE_TITLE}
          </Text>
          <Text style={{ ...typography.bodyS, color: colour.textSub, textAlign: "center", marginBottom: 32 }}>
            {FREE_USES_DONE_MESSAGE}
          </Text>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "itr12_export", action: "upgrade" });
              router.replace("/paywall-upgrade?from=itr12_export_limit" as any);
            }}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 32 }}
          >
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>Upgrade to Pro</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "itr12_export", action: "not_now" });
              safeBack(router);
            }}
            style={{ marginTop: space.lg }}
          >
            <Text style={{ ...typography.bodyS, color: colour.textSub }}>Go back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title="Export setup"
        subtitle="Configure your ITR12 export"
        showBack
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{
          flex: 1,
          backgroundColor: colour.background,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
        }}
        contentContainerStyle={{ paddingBottom: 30 }}
      >
        {loading ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : (
          <>
            {/* ── Tax year selector ── */}
            <View
              style={{
                marginHorizontal: space.md,
                marginTop: space.lg,
                backgroundColor: colour.white,
                borderRadius: radius.md,
                padding: space.md,
                borderWidth: 1,
                borderColor: colour.borderLight,
                marginBottom: space.sm,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: colour.text,
                  marginBottom: 14,
                }}
              >
                Tax year
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {YEARS.map((y) => (
                  <TouchableOpacity
                    key={y}
                    onPress={() => setTaxYear(y)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 10,
                      backgroundColor: taxYear === y ? colour.primary : colour.surface1,
                      alignItems: "center",
                      borderWidth: 1,
                      borderColor: taxYear === y ? colour.primary : colour.borderLight,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: taxYear === y ? colour.onPrimary : colour.textSub,
                      }}
                    >
                      {y}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* ── F3: on turnover tax for this year ── */}
            {onTurnover && (
              <View
                style={{
                  marginHorizontal: space.md,
                  backgroundColor: colour.white,
                  borderRadius: radius.md,
                  padding: space.md,
                  borderWidth: 1,
                  borderColor: colour.borderLight,
                  marginBottom: space.sm,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }}>
                  {`You are on turnover tax for ${taxYear}`}
                </Text>
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                  Your business income and expenses go on the TT03, so this pack leaves them out. It keeps your other income, retirement annuity and medical costs.
                </Text>
                <TouchableOpacity onPress={() => router.push("/turnover-tax-summary" as any)} style={{ marginTop: 10 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: colour.primary }}>Open my turnover tax summary</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Export format selector ── */}
            <View
              style={{
                marginHorizontal: space.md,
                backgroundColor: colour.white,
                borderRadius: radius.md,
                padding: space.md,
                borderWidth: 1,
                borderColor: colour.borderLight,
                marginBottom: space.sm,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: colour.text,
                  marginBottom: 14,
                }}
              >
                Export format
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {FORMATS.map((f) => (
                  <TouchableOpacity
                    key={f.key}
                    onPress={() => setFormat(f.key)}
                    style={{
                      flex: 1,
                      alignItems: "center",
                      paddingVertical: 12,
                      borderRadius: radius.sm,
                      backgroundColor: format === f.key ? colour.primary : colour.surface1,
                      borderWidth: 1,
                      borderColor: format === f.key ? colour.primary : colour.borderLight,
                    }}
                  >
                    <IconSymbol
                      name={f.icon as any}
                      size={20}
                      color={format === f.key ? colour.onPrimary : colour.textSub}
                      style={{ marginBottom: 4 } as any}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "600",
                        textAlign: "center",
                        color: format === f.key ? colour.onPrimary : colour.textSub,
                      }}
                    >
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* ── Include toggles ── */}
            <Text
              style={{
                fontSize: 11,
                fontWeight: "700",
                color: colour.textHint,
                letterSpacing: 0.8,
                paddingHorizontal: space.md,
                marginBottom: 8,
              }}
            >
              Include in export
            </Text>
            <View
              style={{
                borderTopWidth: 1,
                borderBottomWidth: 1,
                borderColor: colour.borderLight,
                overflow: "hidden",
                marginBottom: space.md,
              }}
            >
              {/* VAT and summary only change the PDF. The CSV always has a VAT
                  column and every line, so hide them for a CSV-only export. */}
              {format !== "csv" && (
                <ToggleRow
                  label="VAT details"
                  sub="Show the VAT on each expense and your VAT total"
                  value={includeVAT}
                  onToggle={() => setIncludeVAT((v) => !v)}
                />
              )}
              <ToggleRow
                label="Personal expenses"
                sub="Include non-deductible items for reference"
                value={includePersonal}
                onToggle={() => setIncludePersonal((v) => !v)}
              />
              {format !== "csv" && (
                <ToggleRow
                  label="Summary only"
                  sub={format === "both" ? "PDF shows totals only. The CSV still lists every expense." : "Totals only, without each expense listed"}
                  value={summaryOnly}
                  onToggle={() => setSummaryOnly((v) => !v)}
                />
              )}
            </View>

            {/* ── Export summary card ── */}
            <View
              style={{
                marginHorizontal: space.md,
                backgroundColor: colour.white,
                borderRadius: radius.md,
                padding: space.md,
                marginBottom: space.lg,
                borderWidth: 1,
                borderColor: colour.borderLight,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: colour.text,
                  marginBottom: 10,
                }}
              >
                Export summary
              </Text>
              {[
                { label: "Tax Year",                 value: taxYear },
                { label: "Format",                   value: FORMATS.find((f) => f.key === format)?.label ?? "" },
                { label: "Total Allowable Deductions", value: fmt(totalDeductions) },
                { label: "Categories",               value: `${categoryCount} deductible` },
                { label: "Receipts", value: `${receiptCount} attached` },
                {
                  label: "Est. Tax Saving",
                  value: fmt(estimateTaxSaving(totalDeductions, totalIncome, taxYear)),
                },
              ].map((row, i) => (
                <View
                  key={i}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    marginBottom: 6,
                  }}
                >
                  <Text style={{ fontSize: 12, color: colour.textSub }}>
                    {row.label}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: colour.text }}>
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>

            {/* ── Preview button ── */}
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: "/itr12-export-preview",
                  params: { taxYear },
                })
              }
              style={{
                marginHorizontal: space.md,
                backgroundColor: colour.primary,
                borderRadius: radius.md,
                padding: space.md,
                alignItems: "center",
                marginBottom: space.sm,
              }}
            >
              <Text style={{ color: colour.white, fontSize: 15, fontWeight: "700" }}>
                Preview export
              </Text>
            </TouchableOpacity>

            {/* ── PDF / CSV generate button ── */}
            <TouchableOpacity
              onPress={handleExport}
              disabled={exporting}
              style={{
                marginHorizontal: space.md,
                backgroundColor: exporting ? colour.border : colour.accent,
                borderRadius: radius.md,
                padding: space.md,
                alignItems: "center",
                marginBottom: space.md,
              }}
            >
              {exporting ? (
                <ActivityIndicator color={colour.white} />
              ) : (
                <Text style={{ color: colour.white, fontSize: 15, fontWeight: "700" }}>
                  {format === "pdf"
                    ? "Generate PDF & Share"
                    : format === "csv"
                      ? "Generate CSV & Share"
                      : "Generate PDF + CSV & Share"}
                </Text>
              )}
            </TouchableOpacity>

            {/* ── SARS disclaimer ── */}
            <InfoBanner
              icon="info.circle.fill"
              title="Important notice"
              body="MyExpense prepares your ITR12 data. You must file via SARS eFiling or a registered tax practitioner — MyExpense does not submit to SARS on your behalf."
              style={{ marginHorizontal: space.md }}
            />
          </>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
