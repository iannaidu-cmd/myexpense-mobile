import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { categoriesForWorkspace } from "@/constants/categories";
import { isEnabled } from "@/lib/featureFlags";
import { DateRow } from "@/components/DateRow";
import { DATE_OPTIONS, type DateKey, type DeductibleKey, type SortKey } from "@/lib/expenseFilters";
import { DEFAULT_EXPENSE_FILTERS, useExpenseFilterStore } from "@/stores/expenseFilterStore";
import { colour, radius, space, typography } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
    ScrollView,
    StatusBar,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

const SORT_OPTIONS: { key: SortKey; label: string; sub: string }[] = [
  {
    key: "date_desc",
    label: "Date (Newest first)",
    sub: "Most recent expenses first",
  },
  {
    key: "date_asc",
    label: "Date (Oldest first)",
    sub: "Oldest expenses first",
  },
  {
    key: "amount_desc",
    label: "Amount (High to low)",
    sub: "Largest expenses first",
  },
  {
    key: "amount_asc",
    label: "Amount (Low to high)",
    sub: "Smallest expenses first",
  },
];

// Canonical names only: the old hard-coded list had labels no expense uses.
const ALL_CATEGORIES = "All categories";
// Phase 2 (F12): with phase2_breaks the three new business costs can be filtered too.
const CATEGORIES = [ALL_CATEGORIES, ...categoriesForWorkspace(false, isEnabled("phase2_breaks")).map((c) => c.label)];
const DEDUCTIBILITY: { key: DeductibleKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "deductible", label: "Deductible" },
  { key: "non", label: "Personal" },
];

// Module scope so it keeps a stable identity across renders.
const RadioGroup = ({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) => (
  <View style={{ marginBottom: space.xl }}>
    <Text
      style={[
        typography.labelM,
        { color: colour.textSecondary, marginBottom: space.sm },
      ]}
    >
      {label}
    </Text>
    {options.map((opt) => (
      <TouchableOpacity
        key={opt}
        onPress={() => onChange(opt)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingVertical: space.md,
          borderBottomWidth: 1,
          borderBottomColor: colour.border,
        }}
      >
        <View
          style={{
            width: 20,
            height: 20,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: value === opt ? colour.primary : colour.border,
            alignItems: "center",
            justifyContent: "center",
            marginRight: space.md,
          }}
        >
          {value === opt && (
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: colour.primary,
              }}
            />
          )}
        </View>
        <Text style={[typography.bodyM, { color: colour.textPrimary }]}>
          {opt}
        </Text>
      </TouchableOpacity>
    ))}
  </View>
);

export default function FilterSortScreen() {
  const router = useRouter();
  const { filters, setFilters } = useExpenseFilterStore();
  // Edited here, saved to the store (and so Expense history) on Apply.
  const [sortBy, setSortBy] = useState<SortKey>(filters.sortBy);
  const [category, setCategory] = useState(filters.category ?? ALL_CATEGORIES);
  const [dateKey, setDateKey] = useState<DateKey>(filters.dateKey);
  const [customRange, setCustomRange] = useState(filters.customRange);
  const [deductible, setDeductible] = useState<DeductibleKey>(filters.deductible);

  const handleReset = () => {
    setSortBy(DEFAULT_EXPENSE_FILTERS.sortBy);
    setCategory(ALL_CATEGORIES);
    setDateKey(DEFAULT_EXPENSE_FILTERS.dateKey);
    setDeductible(DEFAULT_EXPENSE_FILTERS.deductible);
  };

  const handleApply = () => {
    setFilters({
      sortBy,
      category: category === ALL_CATEGORIES ? null : category,
      dateKey,
      customRange,
      deductible,
    });
    safeBack(router);
  };

  const dateLabel = DATE_OPTIONS.find((o) => o.key === dateKey)?.label ?? "";
  const deductibleLabel = DEDUCTIBILITY.find((o) => o.key === deductible)?.label ?? "";

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.bgPage }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title="Filter & sort"
        showBack
        right={
          <TouchableOpacity onPress={handleReset} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={[typography.labelM, { color: colour.danger }]}>Reset</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
      >
        {/* Sort */}
        <Text
          style={[
            typography.labelM,
            { color: colour.textSecondary, marginBottom: space.sm },
          ]}
        >
          SORT BY
        </Text>
        {SORT_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.key}
            onPress={() => setSortBy(opt.key)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingVertical: space.md,
              borderBottomWidth: 1,
              borderBottomColor: colour.border,
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 2,
                borderColor:
                  sortBy === opt.key ? colour.primary : colour.border,
                alignItems: "center",
                justifyContent: "center",
                marginRight: space.md,
              }}
            >
              {sortBy === opt.key && (
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: colour.primary,
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[typography.bodyM, { color: colour.textPrimary }]}>
                {opt.label}
              </Text>
              <Text
                style={[typography.caption, { color: colour.textSecondary }]}
              >
                {opt.sub}
              </Text>
            </View>
          </TouchableOpacity>
        ))}

        <View
          style={{
            height: 1,
            backgroundColor: colour.border,
            marginVertical: space.xl,
          }}
        />

        <RadioGroup
          label="DATE RANGE"
          options={DATE_OPTIONS.map((o) => o.label)}
          value={dateLabel}
          onChange={(label) => setDateKey(DATE_OPTIONS.find((o) => o.label === label)?.key ?? "all")}
        />
        {dateKey === "custom" && (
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
        <RadioGroup
          label="CATEGORY"
          options={CATEGORIES}
          value={category}
          onChange={setCategory}
        />
        <RadioGroup
          label="DEDUCTIBILITY"
          options={DEDUCTIBILITY.map((o) => o.label)}
          value={deductibleLabel}
          onChange={(label) => setDeductible(DEDUCTIBILITY.find((o) => o.label === label)?.key ?? "all")}
        />
      </ScrollView>

      {/* Apply button */}
      <View
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: colour.bgCard,
          padding: space.lg,
          borderTopWidth: 1,
          borderTopColor: colour.border,
        }}
      >
        <TouchableOpacity
          onPress={handleApply}
          style={{
            backgroundColor: colour.primary,
            borderRadius: radius.pill,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={[typography.btnL, { color: colour.textOnPrimary }]}>
            Apply Filters
          </Text>
        </TouchableOpacity>
      </View>
      <MXTabBar />
    </SafeAreaView>
  );
}
