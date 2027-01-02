import { showNotice } from "@/components/NoticeHost";
import { ConfirmModal } from "@/components/ConfirmModal";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { NON_DEDUCTIBLE_LABEL } from "@/constants/categories";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import { SBC_TURNOVER_LIMIT, taxYearForDate } from "@/lib/taxRules";
import { vatPeriodContaining, vatPeriodLabel } from "@/lib/vatPeriod";
import { useActiveCompany } from "@/stores/companyStore";
import { incomeExVat, incomeVat } from "@/lib/vat";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** "YYYY-MM-DD" as a local date (no time-zone shift). */
const isoToLocalDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const fmt = (n: number) =>
  `R ${Number(n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        paddingVertical: space.md,
        borderBottomWidth: 1,
        borderBottomColor: colour.border,
      }}
    >
      <Text style={{ ...typography.caption, color: colour.textSecondary, flex: 1 }}>
        {label}
      </Text>
      <Text
        style={{
          ...typography.labelM,
          color: colour.textPrimary,
          flex: 2,
          textAlign: "right",
        }}
      >
        {value}
      </Text>
    </View>
  );
}

export default function IncomeDetailScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [income, setIncome] = useState<any>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showConvertConfirm, setShowConvertConfirm] = useState(false);

  // C13: in a company workspace, the company's income for this payment's year
  // (without VAT), for "What this counts towards".
  const company = useActiveCompany();
  const [yearIncome, setYearIncome] = useState<number | null>(null);

  useEffect(() => {
    if (!id) return;
    incomeService
      .getIncomeById(id)
      .then((data) => {
        setIncome(data);
        setLoading(false);
        if (company && user && data) {
          const year = data.tax_year ?? taxYearForDate(data.date);
          incomeService
            .getIncome(user.id, year)
            .then((rows) => setYearIncome(rows.reduce((t: number, r: any) => t + incomeExVat(r), 0)))
            .catch(() => {});
        }
      })
      .catch((e) => {
        console.error("IncomeDetail load error:", e);
        setLoading(false);
      });
  }, [id, company, user]);

  const confirmDelete = async () => {
    if (!income) return;
    setShowDeleteConfirm(false);
    setDeleting(true);
    try {
      await incomeService.deleteIncome(income.id);
      router.replace("/income-history" as any);
    } catch {
      showNotice({ title: "Couldn't delete this income", message: "Please check your internet connection and try again." });
      setDeleting(false);
    }
  };

  const confirmConvertToExpense = async () => {
    if (!income || !user) return;
    setShowConvertConfirm(false);
    setConverting(true);
    try {
      await expenseService.addExpense(user.id, {
        vendor: income.source,
        amount: income.amount,
        category: NON_DEDUCTIBLE_LABEL,
        tax_year: taxYearForDate(income.date),
        expense_date: income.date,
        is_deductible: false,
        notes: income.description ?? "Converted from income",
      });
      await incomeService.deleteIncome(income.id);
      router.replace("/expense-history" as any);
    } catch {
      showNotice({ title: "Couldn't move this to expenses", message: "Please check your internet connection and try again." });
      setConverting(false);
    }
  };

  // System-managed s8(4)(a) recoupment from a vehicle sale
  // (services/wearAndTearService.ts). It's changed from the vehicle, not here.
  const isRecoupment = !!income?.recoupment_vehicle_id;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title="Income details"
        showBack
        right={
          income && !isRecoupment ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
              <TouchableOpacity
                onPress={() => router.push(`/add-income?id=${income.id}` as any)}
                hitSlop={8}
              >
                <IconSymbol name="pencil" size={20} color={colour.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowDeleteConfirm(true)}
                disabled={deleting}
                hitSlop={8}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={colour.danger} />
                ) : (
                  <IconSymbol name="trash.fill" size={20} color={colour.danger} />
                )}
              </TouchableOpacity>
            </View>
          ) : undefined
        }
      />

      {loading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colour.primary} size="large" />
        </View>
      ) : !income ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ ...typography.bodyM, color: colour.textSecondary }}>
            Income not found.
          </Text>
        </View>
      ) : (
        <>
          {/* Hero amount card */}
          <View
            style={{
              backgroundColor: colour.noir,
              marginHorizontal: space.lg,
              marginTop: space.md,
              marginBottom: space.lg,
              borderRadius: radius.xl,
              padding: space.lg,
              overflow: "hidden",
            }}
          >
            <View style={{
              position: "absolute", width: 160, height: 160, borderRadius: 80,
              backgroundColor: colour.brandTeal, opacity: 0.18, top: -50, right: -40,
            }} />
            <Text style={{ fontSize: 12, color: colour.onNoir2, fontWeight: "500", marginBottom: 8 }}>
              Amount received
            </Text>
            <Text style={{ fontSize: 38, fontWeight: "800", color: colour.onNoir, letterSpacing: -1.5, marginBottom: 4 }}>
              {fmt(income.amount)}
            </Text>
            <Text style={{ fontSize: 13, color: colour.onNoir2, opacity: 0.75 }}>
              {formatDate(income.date)}
            </Text>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingHorizontal: space.lg,
              paddingBottom: space["4xl"],
            }}
            showsVerticalScrollIndicator={false}
          >
            {/* Details card */}
            <View
              style={{
                backgroundColor: colour.bgCard,
                borderRadius: radius.xl,
                paddingHorizontal: space.lg,
                marginBottom: space.lg,
              }}
            >
              <Row label="Source" value={income.source} />
              <Row label="Date" value={formatDate(income.date)} />
              {income.description ? (
                <Row label="Description" value={income.description} />
              ) : null}
              {income.category ? (
                <Row label="Category" value={income.category} />
              ) : null}
              {incomeVat(income) > 0 ? (
                <>
                  <Row label="VAT included" value={fmt(incomeVat(income))} />
                  <Row label="Income without VAT" value={fmt(incomeExVat(income))} />
                </>
              ) : null}
            </View>

            {company ? (
              // C13 detail: what this payment counts towards for the company.
              <View
                style={{
                  backgroundColor: colour.white,
                  borderWidth: 1,
                  borderColor: colour.border,
                  borderRadius: radius.lg,
                  paddingHorizontal: space.lg,
                }}
              >
                <Text style={{ ...typography.labelM, color: colour.text, paddingTop: space.md }}>
                  What this counts towards
                </Text>
                <Row
                  label={`Company income for ${income.tax_year ?? taxYearForDate(income.date)}`}
                  value={yearIncome == null ? "…" : fmt(yearIncome)}
                />
                {company.vat_number ? (
                  <Row
                    label="VAT period"
                    value={company.vat_category
                      ? vatPeriodLabel(vatPeriodContaining(company.vat_category, isoToLocalDate(income.date)))
                      : "Pick the VAT months on the VAT screen"}
                  />
                ) : null}
                <View style={{ paddingVertical: space.md }}>
                  <Text style={{ ...typography.caption, color: colour.textSecondary }}>
                    Small business corporation limit
                  </Text>
                  <Text style={{ ...typography.labelM, color: colour.textPrimary, marginTop: 4 }}>
                    {yearIncome == null ? "…" : `${fmt(yearIncome)} of ${fmt(SBC_TURNOVER_LIMIT)}`}
                  </Text>
                </View>
              </View>
            ) : (
            <View
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.lg,
                padding: space.md,
                flexDirection: "row",
                alignItems: "flex-start",
                gap: space.sm,
              }}
            >
              <IconSymbol name="info.circle.fill" size={16} color={colour.primary} style={{ marginTop: 1 } as any} />
              <Text style={{ ...typography.bodyS, color: colour.textSub, flex: 1, lineHeight: 20 }}>
                This income entry is included in your ITR12 tax calculations for the active tax year.
              </Text>
            </View>
            )}

            {isRecoupment && (
              <TouchableOpacity
                onPress={() =>
                  router.push({ pathname: "/vehicle-form", params: { id: income.recoupment_vehicle_id } })
                }
                style={{
                  marginTop: space.xl,
                  backgroundColor: colour.primary,
                  borderRadius: radius.pill,
                  paddingVertical: 14,
                  alignItems: "center",
                }}
              >
                <Text style={{ ...typography.btnL, color: colour.onPrimary }}>View vehicle sale</Text>
              </TouchableOpacity>
            )}

            {!isRecoupment && (<>
            {/* Reclassify as expense */}
            <TouchableOpacity
              onPress={() => setShowConvertConfirm(true)}
              disabled={converting}
              style={{
                marginTop: space.xl,
                borderRadius: radius.pill,
                borderWidth: 1.5,
                borderColor: colour.primary,
                paddingVertical: 14,
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "center",
                gap: space.sm,
              }}
            >
              {converting ? (
                <ActivityIndicator color={colour.primary} />
              ) : (
                <>
                  <IconSymbol name="arrow.left.arrow.right" size={16} color={colour.primary} />
                  <Text style={{ ...typography.btnL, color: colour.primary }}>
                    Reclassify as expense
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Delete button */}
            <TouchableOpacity
              onPress={() => setShowDeleteConfirm(true)}
              disabled={deleting}
              style={{
                marginTop: space.md,
                borderRadius: radius.pill,
                borderWidth: 1.5,
                borderColor: colour.danger,
                paddingVertical: 14,
                alignItems: "center",
              }}
            >
              <Text style={{ ...typography.btnL, color: colour.danger }}>
                Delete income
              </Text>
            </TouchableOpacity>
            </>)}
          </ScrollView>
        </>
      )}

      <ConfirmModal
        visible={showDeleteConfirm}
        title="Delete income"
        message={income ? `Remove "${income.source}" from your income records? This cannot be undone.` : undefined}
        confirmLabel="Delete"
        cancelLabel="Keep it"
        onConfirm={confirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
      <ConfirmModal
        visible={showConvertConfirm}
        title="Reclassify as expense?"
        message="This will remove the income record and create a new expense entry with the same amount and date."
        confirmLabel="Convert"
        cancelLabel="Cancel"
        onConfirm={confirmConvertToExpense}
        onCancel={() => setShowConvertConfirm(false)}
        icon="arrow.left.arrow.right"
      />

      <MXTabBar />
    </SafeAreaView>
  );
}
