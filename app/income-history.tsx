import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { NoteCard } from "@/components/MXSection";
import { incomeToCheckForVat, incomeVatCheckDoneKey } from "@/lib/itr12Summary";
import { INCOME_VAT_CHECK_TAX_YEAR, incomeExVat, incomeVat } from "@/lib/vat";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { localISODate } from "@/lib/dateInput";
import { colour, radius, space, typography } from "@/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useAppForeground } from "@/hooks/use-app-foreground";
import React, { useCallback, useMemo, useState } from "react";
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

type SourceFilter = "all" | "salary" | "freelance" | "imported" | "year" | "month";

const FILTERS: { key: SourceFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "salary", label: "Salary" },
  { key: "freelance", label: "Freelance" },
  { key: "imported", label: "Imported" },
];

// C13: a company has no salary or freelance income, so its filters are by time.
const COMPANY_FILTERS: { key: SourceFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "year", label: "This year" },
  { key: "month", label: "This month" },
];

const matchesSourceFilter = (item: any, filter: SourceFilter, taxYearNow: string): boolean => {
  if (filter === "all") return true;
  if (filter === "year") return item.tax_year === taxYearNow;
  if (filter === "month") return String(item.date ?? "").slice(0, 7) === localISODate(new Date()).slice(0, 7);
  const s = (item.source ?? "").toLowerCase();
  const desc = (item.description ?? "").toLowerCase();
  if (filter === "imported") return desc.includes("imported from bank");
  if (filter === "salary") return s.includes("salary") || s.includes("wage") || s.includes("employment");
  // freelance — fees for services rendered, consulting, commission, etc.
  return (
    s.includes("consult") ||
    s.includes("fees") ||
    s.includes("services") ||
    s.includes("commission") ||
    s.includes("freelance")
  );
};

const sourceIcon = (source: string): any => {
  const s = source.toLowerCase();
  if (s.includes("salary") || s.includes("wage") || s.includes("employment"))
    return "dollarsign.circle.fill";
  if (s.includes("commission")) return "person.badge.fill";
  if (s.includes("consult") || s.includes("fees") || s.includes("services"))
    return "briefcase.fill";
  if (s.includes("rental") || s.includes("rent")) return "building.2.fill";
  if (s.includes("investment")) return "chart.bar.fill";
  if (s.includes("bonus")) return "star.fill";
  if (s.includes("royalt")) return "doc.text.fill";
  if (s.includes("interest")) return "chart.pie.fill";
  if (s.includes("annuit")) return "calendar";
  if (s.includes("trust")) return "lock.fill";
  if (s.includes("petrol") || s.includes("fuel")) return "car.fill";
  if (s.includes("car") || s.includes("vehicle")) return "car.fill";
  if (s.includes("cell") || s.includes("phone")) return "phone.fill";
  return "dollarsign.circle.fill";
};

export default function IncomeHistoryScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  // Set by the 2025/26 VAT check popup on Home: shows only that tax year.
  const params = useLocalSearchParams<{ taxYear?: string }>();
  const [taxYear, setTaxYear] = useState<string | null>(params.taxYear ?? null);
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatCheckDone, setVatCheckDone] = useState(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [income, setIncome] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<SourceFilter>("all");
  // C13: the company's income when a company is open (incomeService already
  // reads the open workspace); the year is the one the company Home shows.
  const company = useActiveCompany();
  const { activeTaxYear } = useExpenseStore();
  const filters = company ? COMPANY_FILTERS : FILTERS;

  const loadData = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const [data, profile, done] = await Promise.all([
        incomeService.getIncome(user.id),
        profileService.getProfile(user.id).catch(() => null),
        AsyncStorage.getItem(incomeVatCheckDoneKey(user.id)).catch(() => "1"),
      ]);
      setIncome(data);
      setVatRegistered(!!profile?.vat_registered);
      setVatCheckDone(!!done);
    } catch (e) {
      console.error("IncomeHistory load error:", e);
      setError("Failed to load income. Pull down to retry.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  const handleRefresh = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setError(null);
    try {
      const data = await incomeService.getIncome(user.id);
      setIncome(data);
    } catch (e) {
      console.error("IncomeHistory refresh error:", e);
      setError("Failed to load income. Pull down to retry.");
    } finally {
      setRefreshing(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );
  useAppForeground(loadData);


  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return income.filter((e) => {
      const matchSearch =
        (e.source ?? "").toLowerCase().includes(q) ||
        (e.description ?? "").toLowerCase().includes(q);
      return matchSearch && matchesSourceFilter(e, activeFilter, activeTaxYear) && (!taxYear || e.tax_year === taxYear);
    });
  }, [income, search, activeFilter, taxYear, activeTaxYear]);

  // Without VAT, so it matches the income on every tax screen.
  const totalIncome = useMemo(
    () => filtered.reduce((s, e) => s + incomeExVat(e), 0),
    [filtered],
  );
  const anyVat = filtered.some((e) => incomeVat(e) > 0);

  // 2025/26 business income a VAT vendor may still need to mark as
  // including VAT (saved before income could hold VAT).
  const toCheck = useMemo(
    () => incomeToCheckForVat(income.filter((e) => e.tax_year === INCOME_VAT_CHECK_TAX_YEAR)),
    [income],
  );
  // The 2025/26 check is for a person's own income from before company workspaces.
  const showVatCheck = !company && vatRegistered && !vatCheckDone && toCheck.length > 0;

  const markVatCheckDone = () => {
    setVatCheckDone(true);
    if (user) AsyncStorage.setItem(incomeVatCheckDoneKey(user.id), "1").catch(() => {});
  };

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title={company ? "Company income" : "Income history"}
        showBack
        right={
          <TouchableOpacity
            onPress={() => router.push("/add-income" as any)}
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.pill,
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
            }}
          >
            <Text style={{ ...typography.labelS, color: colour.text }}>
              + Add
            </Text>
          </TouchableOpacity>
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
          <View style={{ flex: 1 }}>
            <Text style={{ ...typography.statLabel, color: colour.onNoir2, textTransform: "uppercase" }}>
              {anyVat ? "Income without VAT" : "Total income"}
            </Text>
            <Text
              style={{ ...typography.statValue, color: colour.brandTeal, marginTop: 6 }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {fmt(totalIncome)}
            </Text>
          </View>
          <View style={{ width: 1, backgroundColor: "rgba(255,255,255,0.14)" }} />
          <View style={{ flex: 0.6, paddingLeft: space.md }}>
            <Text style={{ ...typography.statLabel, color: colour.onNoir2, textTransform: "uppercase" }}>
              Entries
            </Text>
            <Text style={{ ...typography.statValue, color: colour.onNoir, marginTop: 6 }}>
              {filtered.length}
            </Text>
          </View>
        </View>

        {filtered.length > 0 && !company && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: space.md,
              paddingTop: space.md,
              borderTopWidth: 1,
              borderTopColor: "rgba(255,255,255,0.14)",
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "500", color: colour.onNoir2, flex: 1 }}>
              All {filtered.length} {filtered.length === 1 ? "entry is" : "entries are"} flagged for ITR12
            </Text>
            <View
              style={{
                backgroundColor: "rgba(255,255,255,0.12)",
                borderRadius: radius.pill,
                paddingHorizontal: space.sm,
                paddingVertical: 4,
              }}
            >
              <Text style={{ ...typography.chipText, color: colour.onNoir }}>Ready</Text>
            </View>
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
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight,
            borderRadius: radius.pill,
            paddingHorizontal: space.md,
            height: 44,
          }}
        >
          <IconSymbol name="magnifyingglass" size={16} color={colour.textHint} style={{ marginRight: space.sm } as any} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search income..."
            placeholderTextColor={colour.textHint}
            style={{ ...typography.searchText, flex: 1, color: colour.textPrimary }}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Text style={{ color: colour.textSecondary, fontSize: 18 }}>
                ×
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {showVatCheck && (
          <View style={{ marginHorizontal: space.lg }}>
            <NoteCard
              icon="doc.text.fill"
              title={`Check ${toCheck.length} ${INCOME_VAT_CHECK_TAX_YEAR} payment${toCheck.length === 1 ? "" : "s"} for VAT`}
              body="Open each payment from a South African client, tap edit and switch on Includes VAT. We'll take the VAT off your income. Payments from overseas clients usually have no VAT."
              style={{ marginBottom: space.sm }}
            />
            <View style={{ flexDirection: "row", gap: space.lg, marginBottom: space.md }}>
              {taxYear !== INCOME_VAT_CHECK_TAX_YEAR && (
                <TouchableOpacity onPress={() => setTaxYear(INCOME_VAT_CHECK_TAX_YEAR)} hitSlop={8}>
                  <Text style={{ ...typography.labelS, color: colour.accentDeep }}>
                    {`Show ${INCOME_VAT_CHECK_TAX_YEAR} only`}
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={markVatCheckDone} hitSlop={8}>
                <Text style={{ ...typography.labelS, color: colour.accentDeep }}>{"I've checked them"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {taxYear && (
          <TouchableOpacity
            onPress={() => setTaxYear(null)}
            hitSlop={8}
            style={{ marginHorizontal: space.lg, marginBottom: space.sm }}
          >
            <Text style={{ ...typography.labelS, color: colour.textSub }}>
              {`Showing ${taxYear} only · `}
              <Text style={{ color: colour.accentDeep }}>Show all years</Text>
            </Text>
          </TouchableOpacity>
        )}

        {/* Filter chips */}
        <View
          style={{
            flexDirection: "row",
            paddingHorizontal: space.lg,
            gap: space.sm,
            marginBottom: space.sm,
          }}
        >
          {filters.map((f) => (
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
        </View>

        {loading ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
            <ActivityIndicator color={colour.primary} size="large" />
          </View>
        ) : error ? (
          <View style={{ alignItems: "center", paddingTop: space["4xl"], paddingHorizontal: space.lg }}>
            <IconSymbol name="exclamationmark.triangle.fill" size={40} color={colour.danger} style={{ marginBottom: space.md } as any} />
            <Text style={{ ...typography.h4, color: colour.text, marginBottom: space.sm, textAlign: "center" }}>{error}</Text>
            <TouchableOpacity onPress={loadData}>
              <Text style={{ ...typography.bodyM, color: colour.primary, fontWeight: "600" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            getItemLayout={(_data, index) => ({
              length: 69,
              offset: 69 * index,
              index,
            })}
            windowSize={10}
            maxToRenderPerBatch={10}
            initialNumToRender={15}
            contentContainerStyle={{
              paddingHorizontal: space.lg,
              paddingBottom: space["4xl"],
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
            ListFooterComponent={
              filtered.length > 0 && !company ? (
                <View
                  style={{
                    flexDirection: "row",
                    gap: space.sm,
                    alignItems: "flex-start",
                    padding: space.md,
                    borderRadius: radius.note,
                    backgroundColor: colour.white,
                    borderWidth: 1,
                    borderColor: colour.border,
                    marginTop: space.sm,
                  }}
                >
                  <IconSymbol name="info.circle.fill" size={15} color={colour.primary} style={{ marginTop: 1 } as any} />
                  <Text style={{ ...typography.noteText, color: colour.text, flex: 1 }}>
                    <Text style={{ fontWeight: "700" }}>Missing something? </Text>
                    Import a bank statement to pull deposits in automatically, or add an IRP5 to capture source codes and PAYE.
                  </Text>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <View style={{ alignItems: "center", paddingTop: space["4xl"] }}>
                <IconSymbol name="dollarsign.circle.fill" size={40} color={colour.textHint} style={{ marginBottom: space.md } as any} />
                <Text style={{ ...typography.h4, color: colour.textPrimary }}>
                  No income recorded
                </Text>
                <Text
                  style={{
                    ...typography.bodyM,
                    color: colour.textSecondary,
                    textAlign: "center",
                    marginTop: space.xs,
                    marginBottom: space.xl,
                  }}
                >
                  {search
                    ? "Try adjusting your search"
                    : "Add your first income entry to get started"}
                </Text>
                {!search && (
                  <TouchableOpacity
                    onPress={() => router.push("/add-income" as any)}
                    style={{
                      backgroundColor: colour.primary,
                      borderRadius: radius.pill,
                      paddingVertical: space.md,
                      paddingHorizontal: space.xl,
                    }}
                  >
                    <Text
                      style={{ ...typography.btnL, color: colour.onPrimary }}
                    >
                      Add income
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                onPress={() => router.push(`/income-detail?id=${item.id}` as any)}
                delayLongPress={500}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: space.md,
                  borderBottomWidth: 1,
                  borderBottomColor: colour.border,
                }}
              >
                {/* Icon */}
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: space.md,
                  }}
                >
                  <IconSymbol name={sourceIcon(item.source)} size={20} color={colour.text} />
                </View>

                {/* Details */}
                <View style={{ flex: 1 }}>
                  <Text
                    style={{ ...typography.itemTitle, color: colour.textPrimary }}
                    numberOfLines={1}
                  >
                    {item.source}
                  </Text>
                  <Text
                    style={{
                      ...typography.itemSub,
                      color: colour.textSecondary,
                      marginTop: 2,
                    }}
                  >
                    {item.description ? `${item.description} · ` : ""}
                    {formatDate(item.date)}
                  </Text>
                </View>

                {/* Amount */}
                <View style={{ alignItems: "flex-end", gap: 5 }}>
                  <Text
                    style={{
                      ...typography.itemAmount,
                      color: colour.text,
                    }}
                  >
                    {fmt(item.amount)}
                  </Text>
                  {company ? (
                    // Plain text, no label shape (brief 5.3).
                    <Text style={{ ...typography.itemSub, color: colour.textSecondary }}>
                      {incomeVat(item) > 0 ? `VAT ${fmt(incomeVat(item))}` : "No VAT"}
                    </Text>
                  ) : (
                    <View
                      style={{
                        backgroundColor: colour.primary + "24",
                        borderRadius: radius.pill,
                        paddingHorizontal: space.sm,
                        paddingVertical: 2,
                      }}
                    >
                      <Text style={{ ...typography.chipText, color: colour.primary }}>
                        {incomeVat(item) > 0 ? "ITR12 · incl. VAT" : "ITR12"}
                      </Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            )}
          />
        )}
      </View>

      <MXTabBar />
    </SafeAreaView>
  );
}
