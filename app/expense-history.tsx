import { ConfirmModal } from "@/components/ConfirmModal";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { expenseService } from "@/services/expenseService";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { withLogbookShare, type VehicleLogbook } from "@/lib/vehicleClaim";
import { cancelReceiptReminders } from "@/services/notificationService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseFilterStore } from "@/stores/expenseFilterStore";
import {
  activeFilterCount,
  applyExpenseFilters,
  DATE_OPTIONS,
  rangeForDateKey,
} from "@/lib/expenseFilters";
import { rangeLabel } from "@/lib/vatPeriod";
import { colour, radius, space, typography } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import { useAppForeground } from "@/hooks/use-app-foreground";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const fmt = (n: number) =>
  `R ${Number(n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (dateStr: string) => {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const deductibleColour = (isDeductible: boolean) =>
  colour.text;

const deductibleChipBg = (isDeductible: boolean) =>
  colour.white;

const FILTERS: { key: "all" | "deductible" | "non"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "deductible", label: "Deductible" },
  { key: "non", label: "Personal" },
];

export default function ExpenseHistoryScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const company = useActiveCompany();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoaded = useRef(false);
  const [expenses, setExpenses] = useState<any[]>([]);
  // One logbook per tax year shown, for the vehicle share in "claimable".
  const [logbooks, setLogbooks] = useState<Record<string, VehicleLogbook>>({});
  const [search, setSearch] = useState("");
  // Dates, category, sort and the All/Deductible/Personal chips live in a
  // store so the Filter & sort screen and Category breakdown can set them.
  const { filters, setFilters, reset: resetFilters } = useExpenseFilterStore();
  const activeFilter = filters.deductible;
  const setActiveFilter = (deductible: typeof activeFilter) => setFilters({ deductible });
  const extraFilters = activeFilterCount(filters);
  const filterSummary = [
    filters.category,
    filters.dateKey === "custom"
      ? rangeLabel(rangeForDateKey("custom", filters.customRange)!)
      : filters.dateKey !== "all"
        ? DATE_OPTIONS.find((o) => o.key === filters.dateKey)?.label
        : null,
  ].filter(Boolean).join(" · ");

  // Bulk edit mode
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchSaving, setBatchSaving] = useState(false);
  const [showBatchDeleteConfirm, setShowBatchDeleteConfirm] = useState(false);

  const enterEditMode = () => {
    setSelectedIds(new Set());
    setEditMode(true);
  };

  const exitEditMode = () => {
    setSelectedIds(new Set());
    setEditMode(false);
  };

  const toggleRowSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleBatchAssign = async (isDeductible: boolean) => {
    if (selectedIds.size === 0) return;
    const ids = [...selectedIds];
    setExpenses((prev) =>
      prev.map((e) => (selectedIds.has(e.id) ? { ...e, is_deductible: isDeductible } : e)),
    );
    setSelectedIds(new Set());
    setEditMode(false);
    setBatchSaving(true);
    try {
      await Promise.all(ids.map((id) => expenseService.updateExpense({ id, is_deductible: isDeductible })));
    } catch {
      // silent — optimistic update already applied
    } finally {
      setBatchSaving(false);
    }
  };

  const handleBatchDelete = () => {
    if (selectedIds.size === 0) return;
    setShowBatchDeleteConfirm(true);
  };

  const confirmBatchDelete = async () => {
    setShowBatchDeleteConfirm(false);
    const ids = [...selectedIds];
    setExpenses((prev) => prev.filter((e) => !selectedIds.has(e.id)));
    setSelectedIds(new Set());
    setEditMode(false);
    try {
      await Promise.all(ids.map((id) => expenseService.deleteExpense(id)));
      cancelReceiptReminders(ids);
    } catch {
      // silent
    }
  };

  const loadLogbooks = useCallback((rows: { tax_year: string }[]) => {
    // The owner's own car logbook never applies to a company's costs.
    if (!user || company) { setLogbooks({}); return; }
    const years = [...new Set(rows.map((r) => r.tax_year))];
    Promise.all(years.map(async (y) => [y, await loadVehicleLogbook(user.id, y)] as const))
      .then((pairs) => setLogbooks(Object.fromEntries(pairs)))
      .catch(() => {});
  }, [user, company]);

  const loadData = useCallback(async (silent = false) => {
    if (!user) { setLoading(false); return; }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await expenseService.getAllExpenses(user.id);
      setExpenses(data);
      loadLogbooks(data);
      hasLoaded.current = true;
    } catch (e) {
      console.error("ExpenseHistory load error:", e);
      setError("Failed to load expenses. Pull down to retry.");
    } finally {
      setLoading(false);
    }
  }, [user, loadLogbooks]);

  const handleRefresh = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setError(null);
    try {
      const data = await expenseService.getAllExpenses(user.id);
      setExpenses(data);
      loadLogbooks(data);
    } catch (e) {
      console.error("ExpenseHistory refresh error:", e);
      setError("Failed to load expenses. Pull down to retry.");
    } finally {
      setRefreshing(false);
    }
  }, [user, loadLogbooks]);

  useFocusEffect(
    useCallback(() => {
      loadData(hasLoaded.current);
    }, [loadData]),
  );
  useAppForeground(() => loadData(true));

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return applyExpenseFilters(expenses, filters).filter(
      (e) =>
        (e.vendor ?? "").toLowerCase().includes(q) ||
        (e.category ?? "").toLowerCase().includes(q) ||
        (e.description ?? "").toLowerCase().includes(q),
    );
  }, [expenses, search, filters]);

  const total = useMemo(
    () => filtered.reduce((s, e) => s + Number(e.amount), 0),
    [filtered],
  );

  const claimable = useMemo(
    () =>
      filtered
        .filter((e) => e.is_deductible)
        .reduce((s, e) => s + Number((logbooks[e.tax_year] ? withLogbookShare(e, logbooks[e.tax_year]) : e).amount), 0),
    [filtered, logbooks],
  );

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((e) => selectedIds.has(e.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((e) => e.id)));
    }
  };

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title={company ? "Company expenses" : "Expense history"}
        showBack
        right={
          editMode ? (
            <TouchableOpacity onPress={exitEditMode}>
              <Text style={{ ...typography.labelM, color: colour.primary }}>Cancel</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => router.push("/filter-sort")}>
              <IconSymbol name="gearshape.fill" size={20} color={colour.textSecondary} />
            </TouchableOpacity>
          )
        }
      />

      {/* Stats hero */}
      <View
        style={{
          marginHorizontal: space.lg,
          marginTop: space.md,
          backgroundColor: colour.heroDark,
          borderRadius: radius.hero,
          padding: space.lg,
        }}
      >
        <View style={{ flexDirection: "row" }}>
          <View style={{ flex: 1.25 }}>
            <Text style={{ ...typography.statLabel, color: colour.onNoir2, textTransform: "uppercase" }}>
              Total spent
            </Text>
            <Text
              style={{ ...typography.statValue, color: colour.onNoir, marginTop: 6 }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {fmt(total)}
            </Text>
          </View>
          <View style={{ width: 1, backgroundColor: "rgba(255,255,255,0.14)" }} />
          <View style={{ flex: 1, paddingLeft: space.md }}>
            <Text style={{ ...typography.statLabel, color: colour.onNoir2, textTransform: "uppercase" }}>
              Claimable
            </Text>
            <Text
              style={{ ...typography.statValue, color: colour.brandTeal, marginTop: 6 }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {fmt(claimable)}
            </Text>
          </View>
          <View style={{ width: 1, backgroundColor: "rgba(255,255,255,0.14)" }} />
          <View style={{ flex: 0.7, paddingLeft: space.md }}>
            <Text style={{ ...typography.statLabel, color: colour.onNoir2, textTransform: "uppercase" }}>
              Expenses
            </Text>
            <Text style={{ ...typography.statValue, color: colour.onNoir, marginTop: 6 }}>
              {filtered.length}
            </Text>
          </View>
        </View>

        {total > 0 && (
          <View
            style={{
              flexDirection: "row",
              height: 6,
              borderRadius: 3,
              overflow: "hidden",
              backgroundColor: "rgba(255,255,255,0.14)",
              marginTop: space.md,
            }}
          >
            <View style={{ flex: claimable, backgroundColor: colour.brandTeal }} />
            <View style={{ flex: Math.max(total - claimable, 0), backgroundColor: colour.primary }} />
          </View>
        )}
      </View>

      {/* Card */}
      <View
        style={{
          flex: 1,
          backgroundColor: colour.bgCard,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
        }}
      >
        {/* Search */}
        <View
          style={{
            margin: space.lg,
            marginBottom: space.sm,
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight,
            borderRadius: radius.pill,
            paddingHorizontal: space.md,
            height: 44,
          }}
        >
          <IconSymbol
            name="magnifyingglass"
            size={16}
            color={colour.textHint}
            style={{ marginRight: space.sm } as any}
          />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={`Search ${expenses.length} expense${expenses.length === 1 ? "" : "s"}`}
            placeholderTextColor={colour.textHint}
            style={{ ...typography.searchText, flex: 1, color: colour.textPrimary }}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Text style={{ color: colour.textSecondary, fontSize: 18 }}>×</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter chips + edit-types button */}
        <View
          style={{
            flexDirection: "row",
            paddingHorizontal: space.lg,
            gap: space.sm,
            marginBottom: space.sm,
            alignItems: "center",
          }}
        >
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              onPress={() => setActiveFilter(f.key)}
              style={{
                borderRadius: radius.full,
                paddingVertical: space.xs,
                paddingHorizontal: space.md,
                backgroundColor: activeFilter === f.key ? colour.primary : colour.white,
                borderWidth: 1,
                borderColor: activeFilter === f.key ? colour.primary : colour.border,
              }}
            >
              <Text
                style={{
                  ...typography.fchipText,
                  color: activeFilter === f.key ? colour.textOnPrimary : colour.textSecondary,
                }}
              >
                {f.label}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPress={() => router.push("/filter-sort" as any)}
            style={{
              borderRadius: radius.full,
              paddingVertical: space.xs,
              paddingHorizontal: space.md,
              backgroundColor: filters.category ? colour.primary : colour.white,
              borderWidth: 1,
              borderColor: filters.category ? colour.primary : colour.border,
            }}
          >
            <Text
              numberOfLines={1}
              style={{ ...typography.fchipText, color: filters.category ? colour.textOnPrimary : colour.textSecondary, maxWidth: 120 }}
            >
              {filters.category ?? "Category"}
            </Text>
          </TouchableOpacity>

          <View style={{ flex: 1 }} />

          {!editMode && (
            <TouchableOpacity
              onPress={enterEditMode}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingVertical: space.xs,
                paddingHorizontal: space.sm,
                borderRadius: radius.full,
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
              }}
            >
              <IconSymbol name="tag.fill" size={11} color={colour.primary} />
              <Text style={{ ...typography.fchipText, color: colour.primary }}>
                Edit types
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {extraFilters > 0 && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: space.lg,
              marginBottom: space.sm,
              gap: space.sm,
            }}
          >
            <Text numberOfLines={1} style={{ ...typography.caption, color: colour.textSecondary, flex: 1 }}>
              {filterSummary || "Sorted"}
            </Text>
            <TouchableOpacity onPress={resetFilters} hitSlop={8}>
              <Text style={{ ...typography.labelS, color: colour.primary }}>Clear filters</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Edit mode: select-all bar */}
        {editMode && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
              marginBottom: space.xs,
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.md,
              marginHorizontal: space.lg,
            }}
          >
            <TouchableOpacity
              onPress={toggleSelectAll}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 4,
                  borderWidth: 2,
                  borderColor: allVisibleSelected ? colour.primary : colour.border,
                  backgroundColor: allVisibleSelected ? colour.primary : colour.bgCard,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {allVisibleSelected && (
                  <IconSymbol name="checkmark" size={10} color={colour.textOnPrimary} />
                )}
              </View>
              <Text style={{ ...typography.labelS, color: colour.textPrimary }}>
                {selectedIds.size > 0
                  ? `${selectedIds.size} selected`
                  : "Select all"}
              </Text>
            </TouchableOpacity>
            <Text style={{ ...typography.caption, color: colour.textSecondary }}>
              Tap rows to select
            </Text>
          </View>
        )}

        {loading ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : error ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"], paddingHorizontal: space.lg }}>
            <IconSymbol name="exclamationmark.triangle.fill" size={40} color={colour.danger} style={{ marginBottom: space.md } as any} />
            <Text style={{ ...typography.h4, color: colour.text, marginBottom: space.sm }}>{error}</Text>
            <TouchableOpacity onPress={() => loadData(false)}>
              <Text style={{ ...typography.bodyM, color: colour.primary, fontWeight: "600" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            windowSize={10}
            maxToRenderPerBatch={10}
            initialNumToRender={15}
            contentContainerStyle={{
              paddingHorizontal: space.lg,
              paddingBottom: editMode ? 120 : space["4xl"],
            }}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                colors={[colour.primary]}
                tintColor={colour.primary}
              />
            }
            ListEmptyComponent={
              <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
                <IconSymbol
                  name="magnifyingglass"
                  size={40}
                  color={colour.textHint}
                  style={{ marginBottom: space.md } as any}
                />
                <Text style={{ ...typography.h4, color: colour.textPrimary }}>
                  No expenses found
                </Text>
                <Text
                  style={{
                    ...typography.bodyM,
                    color: colour.textSecondary,
                    textAlign: "center",
                    marginTop: space.xs,
                  }}
                >
                  {search
                    ? "Try adjusting your search or filters"
                    : "Add your first expense to get started"}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isSelected = selectedIds.has(item.id);
              return (
                <TouchableOpacity
                  onPress={() =>
                    editMode
                      ? toggleRowSelected(item.id)
                      : router.push(`/expense-detail?id=${item.id}` as any)
                  }
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.border,
                    backgroundColor: "transparent",
                  }}
                >
                  {/* Checkbox (edit mode only) */}
                  {editMode && (
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 5,
                        borderWidth: 2,
                        borderColor: isSelected ? colour.primary : colour.border,
                        backgroundColor: isSelected ? colour.primary : colour.bgCard,
                        alignItems: "center",
                        justifyContent: "center",
                        marginRight: space.md,
                      }}
                    >
                      {isSelected && (
                        <IconSymbol name="checkmark" size={11} color={colour.textOnPrimary} />
                      )}
                    </View>
                  )}

                  {/* Icon (normal mode only) */}
                  {!editMode && (
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                        marginRight: space.md,
                      }}
                    >
                      <IconSymbol name="creditcard.fill" size={18} color={colour.primary} />
                    </View>
                  )}

                  <View style={{ flex: 1 }}>
                    <Text
                      style={{ ...typography.itemTitle, color: colour.textPrimary }}
                      numberOfLines={1}
                    >
                      {item.vendor}
                    </Text>
                    <Text
                      style={{ ...typography.itemSub, color: colour.textSecondary, marginTop: 2 }}
                    >
                      {item.category} · {formatDate(item.expense_date)}
                    </Text>
                  </View>

                  <View style={{ alignItems: "flex-end", gap: 5 }}>
                    <Text style={{ ...typography.itemAmount, color: colour.textPrimary }}>
                      {fmt(item.amount)}
                    </Text>
                    <View
                      style={{
                        backgroundColor: deductibleChipBg(item.is_deductible),
                        borderRadius: radius.full,
                        paddingHorizontal: space.sm,
                        paddingVertical: 2,
                      }}
                    >
                      <Text
                        style={{
                          ...typography.chipText,
                          color: deductibleColour(item.is_deductible),
                        }}
                      >
                        {item.is_deductible ? "Business" : "Personal"}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}

        {/* Bulk action bar — shown in edit mode */}
        {editMode && (
          <View
            style={{
              position: "absolute",
              bottom: 6,
              left: space.md,
              right: space.md,
              backgroundColor: colour.bgCard,
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: colour.border,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: -2 },
              shadowOpacity: 0.08,
              shadowRadius: 6,
              elevation: 6,
              paddingHorizontal: space.sm,
              paddingVertical: space.sm,
            }}
          >
            {selectedIds.size === 0 && (
              <Text
                style={{
                  ...typography.caption,
                  color: colour.textSecondary,
                  textAlign: "center",
                  marginBottom: space.xs,
                }}
              >
                Select expenses above, then assign a type
              </Text>
            )}
            <View style={{ flexDirection: "row", gap: space.xs }}>
              <TouchableOpacity
                onPress={() => handleBatchAssign(true)}
                disabled={selectedIds.size === 0 || batchSaving}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  paddingVertical: 10,
                  borderRadius: radius.md,
                  backgroundColor: selectedIds.size > 0 ? colour.brandTeal : colour.bgPage,
                  opacity: selectedIds.size === 0 ? 0.4 : 1,
                }}
              >
                <IconSymbol name="briefcase.fill" size={12} color={selectedIds.size > 0 ? colour.text : colour.textHint} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: selectedIds.size > 0 ? colour.text : colour.textHint }}>
                  Business
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleBatchAssign(false)}
                disabled={selectedIds.size === 0 || batchSaving}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  paddingVertical: 10,
                  borderRadius: radius.md,
                  backgroundColor: selectedIds.size > 0 ? colour.danger : colour.bgPage,
                  opacity: selectedIds.size === 0 ? 0.4 : 1,
                }}
              >
                <IconSymbol name="person.fill" size={12} color={selectedIds.size > 0 ? colour.white : colour.textHint} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: selectedIds.size > 0 ? colour.white : colour.textHint }}>
                  Personal
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleBatchDelete}
                disabled={selectedIds.size === 0 || batchSaving}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  paddingVertical: 10,
                  borderRadius: radius.md,
                  backgroundColor: colour.white,
                  borderWidth: selectedIds.size > 0 ? 1 : 0,
                  borderColor: colour.border,
                  opacity: selectedIds.size === 0 ? 0.4 : 1,
                }}
              >
                <IconSymbol name="trash.fill" size={12} color={selectedIds.size > 0 ? colour.danger : colour.textHint} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: selectedIds.size > 0 ? colour.danger : colour.textHint }}>
                  Delete
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      <MXTabBar />

      <ConfirmModal
        visible={showBatchDeleteConfirm}
        title="Delete expenses"
        message={`Delete ${selectedIds.size} expense${selectedIds.size !== 1 ? "s" : ""}? This cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={confirmBatchDelete}
        onCancel={() => setShowBatchDeleteConfirm(false)}
      />
    </SafeAreaView>
  );
}
