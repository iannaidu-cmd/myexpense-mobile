// Spreadsheet of expenses for any dates and any categories, grouped by
// category with subtotals (services/csvExportService.ts). For checking,
// editing and merging with other records, e.g. for a VAT return.
// Each export counts as one free use, logged like the ITR12 export.

import { DateRow } from "@/components/DateRow";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { CATEGORIES } from "@/constants/categories";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { DATE_OPTIONS, rangeForDateKey, type DateKey } from "@/lib/expenseFilters";
import { canonicalCategory } from "@/lib/itr12Summary";
import { safeBack } from "@/lib/navigation";
import { lastFinishedVatPeriod, rangeLabel, shiftVatPeriod, vatPeriodLabel, type DateRange } from "@/lib/vatPeriod";
import { localISODate } from "@/lib/dateInput";
import { exportExpensesByCategoryCSV } from "@/services/csvExportService";
import { expenseService } from "@/services/expenseService";
import { countFreeUses } from "@/services/freeUsageService";
import { trackFunnel } from "@/services/funnelService";
import { logItr12Export } from "@/services/itr12ExportService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import type { Expense, Profile } from "@/types/database";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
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

type Choice = DateKey | "vatPeriod";

// "All time" isn't offered: an export needs an end date people can see.
const DATE_CHOICES = DATE_OPTIONS.filter((o) => o.key !== "all");

function defaultCustomRange(): DateRange {
  const now = new Date();
  return {
    start: localISODate(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
    end: localISODate(new Date(now.getFullYear(), now.getMonth(), 0)),
  };
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderColor: active ? colour.primary : colour.border,
        backgroundColor: active ? colour.primary : "transparent",
      }}
    >
      <Text style={{ ...typography.labelS, color: active ? colour.textOnPrimary : colour.textSecondary }}>{label}</Text>
    </TouchableOpacity>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <Text style={{ ...typography.labelM, color: colour.textSecondary, marginBottom: space.sm, marginTop: space.xl }}>
      {children}
    </Text>
  );
}

export default function ExportExpensesScreen() {
  const router = useRouter();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();

  // ── Free-use gate (same rules as the ITR12 export) ─────────────────────────
  const [premiumChecked, setPremiumChecked] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);
  useEffect(() => {
    if (!premiumChecked || !user || isPremium) return;
    countFreeUses(user.id)
      .then((count) => {
        if (count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "expense_export", limit: FREE_USE_LIMIT, count });
          setLimitReached(true);
        }
      })
      .catch(() => {})
      .finally(() => setFreeCountChecked(true));
  }, [premiumChecked, isPremium, user]);
  // Sticky once open, like the ITR12 export screen.
  const [gateReady, setGateReady] = useState(false);
  if (!gateReady && premiumChecked && !!user && (isPremium || freeCountChecked)) {
    setGateReady(true);
  }

  // ── Choices ────────────────────────────────────────────────────────────────
  const [profile, setProfile] = useState<Profile | null>(null);
  const [choice, setChoice] = useState<Choice>("lastMonth");
  const [vatOffset, setVatOffset] = useState(0);
  const [customRange, setCustomRange] = useState<DateRange>(defaultCustomRange);
  // null = every category.
  const [categories, setCategories] = useState<string[] | null>(null);
  const [includePersonal, setIncludePersonal] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!user) return;
    profileService.getProfile(user.id).then(setProfile).catch(() => {});
  }, [user]);
  const vatCategory = profile?.vat_registered ? profile.vat_category : null;

  const today = localISODate(new Date());
  const range = useMemo((): DateRange => {
    const [y, m, d] = today.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    if (choice === "vatPeriod" && vatCategory) {
      return shiftVatPeriod(lastFinishedVatPeriod(vatCategory, day), vatOffset);
    }
    return rangeForDateKey(choice === "vatPeriod" ? "lastMonth" : choice, customRange, day)!;
  }, [today, choice, vatCategory, vatOffset, customRange]);

  // Count what the export will hold, so an empty export isn't a wasted use.
  // Keyed by the dates they were loaded for, so a stale list never counts.
  const rangeKey = `${range.start}|${range.end}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: Expense[] } | null>(null);
  useEffect(() => {
    if (!user) return;
    let live = true;
    const key = `${range.start}|${range.end}`;
    expenseService
      .getExpensesInRange(user.id, range.start, range.end)
      .then((r) => { if (live) setLoaded({ key, rows: r }); })
      .catch(() => { if (live) setLoaded({ key, rows: [] }); });
    return () => { live = false; };
  }, [user, range.start, range.end]);
  const rows = loaded?.key === rangeKey ? loaded.rows : null;
  const count = rows
    ? rows.filter(
        (e) =>
          (includePersonal || e.is_deductible) &&
          (!categories || categories.includes(canonicalCategory(e.category))),
      ).length
    : null;

  const toggleCategory = (label: string) => {
    setCategories((prev) => {
      const current = prev ?? [];
      const next = current.includes(label) ? current.filter((c) => c !== label) : [...current, label];
      return next.length === 0 ? null : next;
    });
  };

  const handleExport = async () => {
    if (!user) return;
    if (!count) {
      showNotice({ title: "No expenses to export", message: "There are no expenses for those dates and categories.", tone: "info" });
      return;
    }
    if (!isPremium) {
      const used = await countFreeUses(user.id).catch(() => null);
      if (used !== null && used >= FREE_USE_LIMIT) {
        trackFunnel("limit_reached", { feature: "expense_export", limit: FREE_USE_LIMIT, count: used });
        setLimitReached(true);
        return;
      }
    }
    setExporting(true);
    try {
      const exported = await exportExpensesByCategoryCSV({ userId: user.id, range, categories, includePersonal });
      if (exported > 0) {
        await logItr12Export(user.id).catch((e) => console.warn("logItr12Export failed:", e.message));
      }
    } catch {
      showNotice({ title: "Couldn't create your spreadsheet", message: "Please check your internet connection and try again." });
    } finally {
      setExporting(false);
    }
  };

  if (!gateReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colour.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colour.primary} size="large" />
      </View>
    );
  }

  if (limitReached) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Export expenses" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Text style={{ ...typography.bodyM, fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12, textAlign: "center" }}>
            {FREE_USES_DONE_TITLE}
          </Text>
          <Text style={{ ...typography.bodyS, color: colour.textSub, textAlign: "center", marginBottom: 32 }}>
            {FREE_USES_DONE_MESSAGE}
          </Text>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "expense_export", action: "upgrade" });
              router.replace("/paywall-upgrade?from=expense_export_limit" as any);
            }}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 32 }}
          >
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>Upgrade to Pro</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "expense_export", action: "not_now" });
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
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Export expenses" subtitle="Spreadsheet by category" showBack backLabel="Reports" />

      <ScrollView
        style={{ flex: 1, backgroundColor: colour.bgCard, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: space["4xl"] }}
      >
        <Text style={{ ...typography.bodyS, color: colour.textSecondary }}>
          Every expense for the dates you choose, listed under its category with a subtotal for each. Opens in Excel or Google Sheets.
        </Text>

        <SectionLabel>Dates</SectionLabel>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {vatCategory && (
            <Chip label="VAT period" active={choice === "vatPeriod"} onPress={() => setChoice("vatPeriod")} />
          )}
          {DATE_CHOICES.map((o) => (
            <Chip key={o.key} label={o.label} active={choice === o.key} onPress={() => setChoice(o.key)} />
          ))}
        </View>

        {choice === "vatPeriod" && vatCategory ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space.md }}>
            <TouchableOpacity onPress={() => setVatOffset((o) => o - 1)} accessibilityLabel="Previous VAT period" hitSlop={12} style={{ padding: space.sm }}>
              <IconSymbol name="chevron.left" size={20} color={colour.primary} />
            </TouchableOpacity>
            <View style={{ alignItems: "center" }}>
              <Text style={{ ...typography.labelM, color: colour.textPrimary }}>{vatPeriodLabel(range)}</Text>
              <Text style={{ ...typography.caption, color: colour.textSecondary }}>{rangeLabel(range)}</Text>
            </View>
            <TouchableOpacity
              onPress={() => setVatOffset((o) => o + 1)}
              disabled={vatOffset >= 1}
              accessibilityLabel="Next VAT period"
              hitSlop={12}
              style={{ padding: space.sm, opacity: vatOffset >= 1 ? 0.3 : 1 }}
            >
              <IconSymbol name="chevron.right" size={20} color={colour.primary} />
            </TouchableOpacity>
          </View>
        ) : choice === "custom" ? (
          <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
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
        ) : (
          <Text style={{ ...typography.caption, color: colour.textSecondary, marginTop: space.sm }}>{rangeLabel(range)}</Text>
        )}

        <SectionLabel>Categories</SectionLabel>
        <View style={{ borderWidth: 1, borderColor: colour.borderLight, borderRadius: radius.md, backgroundColor: colour.white }}>
          {[{ label: "All categories" }, ...CATEGORIES].map((c, i) => {
            const isAll = i === 0;
            const checked = isAll ? categories === null : !!categories?.includes(c.label);
            return (
              <TouchableOpacity
                key={c.label}
                onPress={() => (isAll ? setCategories(null) : toggleCategory(c.label))}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 12,
                  paddingHorizontal: space.md,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: colour.borderLight,
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 4,
                    borderWidth: 2,
                    borderColor: checked ? colour.primary : colour.border,
                    backgroundColor: checked ? colour.primary : colour.white,
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: space.md,
                  }}
                >
                  {checked && <IconSymbol name="checkmark" size={12} color={colour.textOnPrimary} />}
                </View>
                <Text style={{ ...typography.bodyM, color: colour.textPrimary, fontWeight: isAll ? "600" : "400" }}>{c.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            marginTop: space.xl,
            padding: space.md,
            borderWidth: 1,
            borderColor: colour.borderLight,
            borderRadius: radius.md,
            backgroundColor: colour.white,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: colour.text }}>Personal expenses</Text>
            <Text style={{ fontSize: 12, color: colour.textSub, marginTop: 2 }}>Include costs you can't claim, marked N</Text>
          </View>
          <Switch
            value={includePersonal}
            onValueChange={setIncludePersonal}
            trackColor={{ false: colour.border, true: colour.accent }}
            thumbColor={colour.white}
          />
        </View>

        <Text style={{ ...typography.bodyS, color: colour.textSecondary, marginTop: space.xl, textAlign: "center" }}>
          {count === null ? "Counting expenses…" : `${count} expense${count === 1 ? "" : "s"} in this spreadsheet`}
        </Text>

        <TouchableOpacity
          onPress={handleExport}
          disabled={exporting || count === null}
          style={{
            marginTop: space.md,
            height: 52,
            borderRadius: radius.pill,
            backgroundColor: colour.primary,
            alignItems: "center",
            justifyContent: "center",
            opacity: count === null ? 0.5 : 1,
          }}
        >
          {exporting ? (
            <ActivityIndicator color={colour.onPrimary} size="small" />
          ) : (
            <Text style={{ ...typography.btnL, color: colour.onPrimary }}>Export spreadsheet</Text>
          )}
        </TouchableOpacity>
        {!isPremium && (
          <Text style={{ ...typography.caption, color: colour.textSecondary, marginTop: space.sm, textAlign: "center" }}>
            Each export uses one of your {FREE_USE_LIMIT} free uses.
          </Text>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
