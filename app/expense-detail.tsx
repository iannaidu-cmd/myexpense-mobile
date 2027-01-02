import { showNotice } from "@/components/NoticeHost";
import { ClaimFromCompany } from "@/components/ClaimSheet";
import { ConfirmModal } from "@/components/ConfirmModal";
import { InfoBanner } from "@/components/InfoBanner";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { BAD_DEBTS_CATEGORY, RENTAL_CATEGORY, STAFF_COSTS_CATEGORY, STOCK_CATEGORY } from "@/constants/categories";
import { incomeName } from "@/lib/badDebts";
import { isEnabled } from "@/lib/featureFlags";
import { RETIREMENT_ANNUITY_CATEGORY, canonicalCategory } from "@/lib/itr12Summary";
import { estimateTaxSaving, taxYearForDate } from "@/lib/taxRules";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { profileService } from "@/services/profileService";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { cancelReceiptReminders } from "@/services/notificationService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import { ACTIVE_TAX_YEAR } from "@/types/database";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { assetService, type Asset } from "@/services/assetService";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");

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

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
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
      <Text
        style={{ ...typography.rowKey, color: colour.textSecondary, flex: 1 }}
      >
        {label}
      </Text>
      <Text
        style={{
          ...typography.rowValue,
          color: accent ? colour.primary : colour.textPrimary,
          textAlign: "right",
          flex: 1.5,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

// ─── Full-screen receipt viewer ───────────────────────────────────────────────
function ReceiptViewer({
  visible,
  storagePath,
  onClose,
}: {
  visible: boolean;
  storagePath: string;
  onClose: () => void;
}) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  // Clear the previous receipt as soon as the viewer opens (or the receipt
  // changes). Done during render rather than in the fetch effect below, so the
  // old image never shows for a frame.
  const openKey = visible && storagePath ? storagePath : null;
  const [prevOpenKey, setPrevOpenKey] = useState<string | null>(null);
  if (openKey !== prevOpenKey) {
    setPrevOpenKey(openKey);
    if (openKey) {
      setSignedUrl(null);
      setError(false);
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!visible || !storagePath) return;

    const generate = async () => {
      try {
        const { supabase } = await import("@/lib/supabase");
        const { data, error: signErr } = await supabase.storage
          .from("receipts")
          .createSignedUrl(storagePath, 300); // 5-minute TTL — enough to view
        if (signErr || !data?.signedUrl)
          throw new Error(signErr?.message ?? "Failed to generate URL");
        setSignedUrl(data.signedUrl);
      } catch (e) {
        console.error("ReceiptViewer signed URL error:", e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };

    generate();
  }, [visible, storagePath]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.95)",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {/* Close button */}
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          style={{
            position: "absolute",
            top: 52,
            right: space.lg,
            zIndex: 10,
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <IconSymbol name="xmark" size={18} color="#fff" />
        </TouchableOpacity>

        {/* Label */}
        <Text
          style={{
            ...typography.labelS,
            color: "rgba(255,255,255,0.6)",
            position: "absolute",
            top: 60,
            left: space.lg,
          }}
        >
          RECEIPT
        </Text>

        {loading && (
          <View style={{ alignItems: "center" }}>
            <ActivityIndicator color="#fff" size="large" />
            <Text
              style={{
                ...typography.bodyS,
                color: "rgba(255,255,255,0.6)",
                marginTop: space.md,
              }}
            >
              Loading receipt…
            </Text>
          </View>
        )}

        {error && !loading && (
          <View style={{ alignItems: "center", paddingHorizontal: space.xl }}>
            <IconSymbol name="exclamationmark.circle" size={40} color="#fff" style={{ marginBottom: space.md } as any} />
            <Text
              style={{
                ...typography.bodyM,
                color: "#fff",
                textAlign: "center",
                marginBottom: space.sm,
              }}
            >
              Could not load receipt
            </Text>
            <Text
              style={{
                ...typography.bodyS,
                color: "rgba(255,255,255,0.5)",
                textAlign: "center",
              }}
            >
              The receipt may have been deleted from storage.
            </Text>
          </View>
        )}

        {signedUrl && !loading && (
          <Image
            source={{ uri: signedUrl }}
            style={{
              width: SCREEN_WIDTH - 32,
              height: SCREEN_HEIGHT * 0.75,
              borderRadius: radius.lg,
            }}
            resizeMode="contain"
          />
        )}

        {/* Footer note */}
        {signedUrl && (
          <Text
            style={{
              ...typography.bodyXS,
              color: "rgba(255,255,255,0.3)",
              position: "absolute",
              bottom: 40,
            }}
          >
            Secure view · Link expires in 5 minutes
          </Text>
        )}
      </View>
    </Modal>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────
const F12_CATEGORIES = new Set([STAFF_COSTS_CATEGORY, STOCK_CATEGORY, BAD_DEBTS_CATEGORY]);

export default function ExpenseDetailScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [expense, setExpense] = useState<any>(null);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showConvertConfirm, setShowConvertConfirm] = useState(false);
  // F3: registered for turnover tax in this expense's tax year. Business
  // expenses don't lower turnover tax; retirement annuity still lowers
  // income tax on other income.
  const [registeredOn, setRegisteredOn] = useState<string | null>(null);
  // Extra 4: equipment can be claimed over the years on Things you own.
  const activeCompany = useActiveCompany();
  const side = useSideRole();
  const assetsOn = !!user && !activeCompany && isEnabled("phase2_breaks") && side === "self_employed";
  const [linkedAsset, setLinkedAsset] = useState<Asset | null | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!assetsOn || !id) return;
      let live = true;
      assetService
        .listPersonal(user!.id)
        .then((l) => live && setLinkedAsset(l.find((a) => a.expense_id === id) ?? null))
        .catch(() => live && setLinkedAsset(null));
      return () => { live = false; };
    }, [assetsOn, id, user]),
  );
  useEffect(() => {
    if (!user || !isEnabled("phase2_breaks")) return;
    profileService.getProfile(user.id).then((p) => setRegisteredOn(p?.turnover_tax_registered_on ?? null)).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!id) return;
    expenseService
      .getExpenseById(id)
      .then((data) => {
        setExpense(data);
        setLoading(false);
      })
      .catch((e) => {
        console.error("ExpenseDetail load error:", e);
        setLoading(false);
      });
  }, [id]);

  // F12: Staff costs, Stock and materials and Bad debts show the tax they
  // save as an estimate (never "refund"), and a bad debt shows its income.
  const [linkedIncome, setLinkedIncome] = useState<string | null>(null);
  const [taxSaved, setTaxSaved] = useState<number | null>(null);
  useEffect(() => {
    if (!user || !expense || !isEnabled("phase2_breaks")) return;
    if (!expense.is_deductible || (expense as { company_id?: string | null }).company_id) return;
    if (!F12_CATEGORIES.has(expense.category)) return;
    if (expense.bad_debt_income_id) {
      incomeService.getIncomeById(expense.bad_debt_income_id).then((i) => setLinkedIncome(incomeName(i))).catch(() => {});
    }
    (async () => {
      const year = expense.tax_year ?? taxYearForDate(expense.expense_date);
      const profile = await profileService.getProfile(user.id);
      const vatRegistered = profile?.vat_registered ?? false;
      const [estimate, income, totals] = await Promise.all([
        taxLiabilityService.getEstimate(user.id, year).catch(() => null),
        incomeService.getTotals(user.id, year),
        expenseService.getTotals(user.id, year, vatRegistered),
      ]);
      const claimed = Number(expense.amount) - (vatRegistered ? Number(expense.vat_amount ?? 0) : 0);
      // Income SARS taxes with this cost already taken off.
      const after = estimate ? Number(estimate.taxable_income) : Math.max(0, income.totalIncome - totals.totalDeductions);
      setTaxSaved(estimateTaxSaving(claimed, after + claimed, year));
    })().catch(() => {});
  }, [user, expense]);

  const handleDelete = () => setShowDeleteConfirm(true);

  const confirmConvertToIncome = async () => {
    if (!expense || !user) return;
    setShowConvertConfirm(false);
    setConverting(true);
    try {
      await incomeService.addIncome(user.id, {
        amount: expense.amount,
        source: expense.vendor,
        date: expense.expense_date,
        description: expense.notes ?? "Converted from expense",
        tax_year: taxYearForDate(expense.expense_date),
      });
      await expenseService.deleteExpense(expense.id);
      cancelReceiptReminders([expense.id]);
      router.replace("/income-history" as any);
    } catch {
      showNotice({ title: "Couldn't move this to income", message: "Please check your internet connection and try again." });
      setConverting(false);
    }
  };

  const confirmDelete = async () => {
    if (!expense) return;
    setShowDeleteConfirm(false);
    setDeleting(true);
    try {
      await expenseService.deleteExpense(expense.id);
      cancelReceiptReminders([expense.id]);
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't delete this expense", message: "Please check your internet connection and try again." });
      setDeleting(false);
    }
  };

  // Determine the storage path for signed URL generation.
  // Prefer expense.storage_path — fall back to deriving from receipt_url if needed.
  const storagePath: string = expense?.storage_path ?? "";

  if (loading) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={{ flex: 1, backgroundColor: colour.background }}
      >
        <View
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <ActivityIndicator color={colour.primary} size="large" />
        </View>
      </SafeAreaView>
    );
  }

  if (!expense) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={{ flex: 1, backgroundColor: colour.background }}
      >
        <View
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ ...typography.bodyM, color: colour.textSub }}>
            Expense not found.
          </Text>
          <TouchableOpacity
            onPress={() => safeBack(router)}
            style={{ marginTop: space.lg }}
          >
            <Text style={{ ...typography.bodyM, color: colour.primary }}>
              Go back
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // System-managed s11(e) row (services/wearAndTearService.ts).
  const isWearAndTear = !!expense.wear_and_tear_vehicle_id;
  // Phase 2 (extra 2): a rental property cost is changed on its property screen.
  const isRentalCost = expense.category === RENTAL_CATEGORY;
  const rentalHref = expense.rental_property_id ? `/rental-property?id=${expense.rental_property_id}` : "/rental-properties";
  // A sole proprietor's payroll month makes its own Staff costs expense; it
  // changes with the payroll, so it's changed there.
  const isPayrollCost = !!expense.payroll_month_id;
  const payrollHref = `/payroll?month=${(expense.expense_date ?? "").slice(0, 7)}`;

  const claimable = expense.is_deductible ? Number(expense.amount) : 0;
  const noTurnoverEffect =
    !!expense.is_deductible &&
    !expense.company_id &&
    canonicalCategory(expense.category) !== RETIREMENT_ANNUITY_CATEGORY &&
    onTurnoverTaxFor(registeredOn, taxYearForDate(expense.expense_date));
  const showTaxSaved = taxSaved !== null && !noTurnoverEffect;
  const itr12Code = expense.itr12_code ?? "S11(a)";
  const hasReceipt = !!storagePath || !!expense.receipt_url;

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      {/* Receipt viewer modal */}
      <ReceiptViewer
        visible={viewerVisible}
        storagePath={storagePath}
        onClose={() => setViewerVisible(false)}
      />

      <MXHeader
        title="Expense detail"
        showBack
        right={isWearAndTear ? undefined : (
          <TouchableOpacity
            onPress={() => router.push((isPayrollCost ? payrollHref : isRentalCost ? rentalHref : `/edit-expense?id=${expense.id}`) as any)}
            style={{ backgroundColor: colour.white, borderWidth: 1, borderColor: colour.border, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs }}
          >
            <Text style={{ ...typography.labelS, color: colour.text }}>Edit</Text>
          </TouchableOpacity>
        )}
      />

      {/* Content */}
      <ScrollView
        style={{
          flex: 1,
          backgroundColor: colour.bgCard,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
        }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
      >
        {/* Hero — amount, vendor, chips and the claimable/non-deductible line
            all live in one dark card, matching the mockup's merged hero
            rather than splitting the amount (header) from the claimable
            figure (a separate card further down). */}
        <View
          style={{
            backgroundColor: colour.heroDark,
            borderRadius: radius.hero,
            padding: space.lg,
            marginBottom: space.xl,
          }}
        >
          <Text style={{ ...typography.eyebrow, color: colour.onNoir2, textTransform: "uppercase" }}>
            {(expense.category ?? "Expense")} · {formatDate(expense.expense_date)}
          </Text>
          <Text style={{ ...typography.heroAmount, color: colour.onNoir, marginTop: 10 }}>
            {fmt(expense.amount)}
          </Text>
          <Text style={{ fontSize: 14, fontWeight: "600", color: colour.onNoir2, marginTop: 6 }}>
            {expense.vendor}
          </Text>

          <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
            {itr12Code ? (
              <View style={{
                backgroundColor: "rgba(255,255,255,0.12)", borderRadius: radius.full,
                paddingVertical: 5, paddingHorizontal: space.sm,
              }}>
                <Text style={{ ...typography.chipText, color: colour.onNoir }}>{itr12Code}</Text>
              </View>
            ) : null}
            <View style={{
              backgroundColor: expense.is_deductible ? colour.brandTeal : colour.danger,
              borderRadius: radius.full, paddingVertical: 5, paddingHorizontal: space.sm,
            }}>
              <Text style={{ ...typography.chipText, color: expense.is_deductible ? colour.text : colour.white }}>
                {expense.is_deductible ? "Deductible" : "Non-deductible"}
              </Text>
            </View>
          </View>

          <View
            style={{
              marginTop: space.lg,
              paddingTop: space.md,
              borderTopWidth: 1,
              borderTopColor: "rgba(255,255,255,0.14)",
              flexDirection: "row",
              alignItems: "flex-end",
              justifyContent: "space-between",
            }}
          >
            <View>
              <Text style={{ ...typography.eyebrow, color: colour.onNoir2, textTransform: "uppercase" }}>
                {noTurnoverEffect ? "Does not lower turnover tax" : showTaxSaved ? "Lowers the income you pay tax on" : expense.is_deductible ? "Tax claimable" : "Not deductible"}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: "rgba(255,255,255,0.5)", marginTop: 4 }}>
                {noTurnoverEffect
                  ? "You are registered for turnover tax. Keep the slip anyway."
                  : showTaxSaved
                  ? "Tax saved. Estimate at your current tax rate. SARS does not pay this back to you."
                  : expense.is_deductible ? `ITR12 · full amount` : "Cannot be claimed on your ITR12"}
              </Text>
            </View>
            {expense.is_deductible && !noTurnoverEffect && (
              <Text style={{ ...typography.claimValue, color: colour.brandTeal }}>
                {fmt(showTaxSaved ? taxSaved : claimable)}
              </Text>
            )}
          </View>
        </View>

        {/* Details */}
        <Text
          style={{
            ...typography.eyebrow,
            color: colour.textSecondary,
            textTransform: "uppercase",
            marginBottom: space.sm,
          }}
        >
          DETAILS
        </Text>
        <View
          style={{
            backgroundColor: colour.bgCard,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colour.border,
            paddingHorizontal: space.lg,
            marginBottom: space.xl,
          }}
        >
          <Row label="Category" value={expense.category ?? "–"} />
          {linkedIncome ? <Row label="Linked income" value={linkedIncome} /> : null}
          <Row label="Vendor" value={expense.vendor ?? "–"} />
          <Row label="Date" value={formatDate(expense.expense_date)} />
          <Row label="Tax year" value={expense.tax_year ?? ACTIVE_TAX_YEAR} />
          <Row label="Currency" value={expense.currency ?? "ZAR"} />
          {expense.vat_amount ? (
            <Row label="VAT amount" value={fmt(expense.vat_amount)} />
          ) : null}
          {expense.notes ? <Row label="Notes" value={expense.notes} /> : null}
          <Row
            label="Reference"
            value={expense.id.slice(0, 8).toUpperCase()}
            accent
          />
        </View>

        {/* Receipt */}
        <TouchableOpacity
          onPress={() => {
            if (hasReceipt && storagePath) {
              setViewerVisible(true);
            } else {
              router.push({
                pathname: "/scan-receipt-camera",
                params: { expenseId: expense.id },
              } as any);
            }
          }}
          style={{
            backgroundColor: hasReceipt ? colour.heroDark : colour.bgPage,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: hasReceipt ? colour.heroDark : colour.border,
            padding: space.lg,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: space.xl,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: "transparent", alignItems: "center", justifyContent: "center", marginRight: space.sm }}>
              <IconSymbol name={hasReceipt ? "doc.fill" : "paperclip"} size={16} color={hasReceipt ? colour.white : colour.textSub} />
            </View>
            <View>
              <Text
                style={{
                  ...typography.cardTitle,
                  color: hasReceipt ? colour.onNoir : colour.textSecondary,
                }}
              >
                {hasReceipt ? "Receipt attached" : "No receipt uploaded"}
              </Text>
              <Text
                style={{ ...typography.mSub, marginTop: 3, color: hasReceipt ? colour.onNoir2 : colour.textSecondary }}
              >
                {hasReceipt ? "Tap to view full screen" : "Tap to add receipt"}
              </Text>
            </View>
          </View>
          <Text style={{ color: hasReceipt ? colour.onNoir2 : colour.textSecondary, fontSize: 18 }}>›</Text>
        </TouchableOpacity>

        {/* SARS compliance note */}
        <View
          style={{
            backgroundColor: colour.heroDark,
            borderRadius: radius.card,
            padding: space.md,
            marginBottom: space.xl,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs, marginBottom: space.xs }}>
            <IconSymbol name="checkmark.seal.fill" size={14} color={colour.primary} />
            <Text style={{ ...typography.labelS, color: colour.onNoir }}>
              SARS compliance
            </Text>
          </View>
          <Text style={{ ...typography.bodyS, color: colour.onNoir2 }}>
            Keep this receipt for 5 years from the date of assessment. Required
            for {itr12Code} deduction claims on your ITR12.
          </Text>
        </View>

        {/* Wear & tear rows are recalculated from the vehicle and logbook, so
            they're changed there rather than edited by hand. */}
        {isWearAndTear && (
          <>
            <InfoBanner
              icon="car.fill"
              title="Calculated automatically"
              body="We work out this wear & tear claim from what you paid for your vehicle and how much of your driving was for work. It updates by itself when those change."
              style={{ marginBottom: space.md }}
            />
            <TouchableOpacity
              onPress={() =>
                router.push({ pathname: "/vehicle-form", params: { id: expense.wear_and_tear_vehicle_id } })
              }
              style={{
                backgroundColor: colour.primary,
                borderRadius: radius.pill,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
                marginBottom: space.md,
              }}
            >
              <Text style={{ ...typography.mBtn, color: colour.textOnPrimary }}>View vehicle</Text>
            </TouchableOpacity>
          </>
        )}

        {/* Actions */}
        {/* Phase 2, D4: staff send a personal slip to their company. */}
        {!isWearAndTear && !expense.company_id && expense.user_id === user?.id && Number(expense.amount) > 0 && (
          <ClaimFromCompany
            record={{
              kind: "expense",
              expenseId: expense.id,
              description: expense.vendor || expense.category || "Work cost",
              date: expense.expense_date,
              amount: Number(expense.amount),
              hasSlip: hasReceipt,
            }}
          />
        )}
        {isRentalCost && (
          <TouchableOpacity
            onPress={() => router.push(rentalHref as any)}
            style={{
              backgroundColor: colour.primary,
              borderRadius: radius.pill,
              height: 52,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: space.md,
            }}
          >
            <Text style={{ ...typography.mBtn, color: colour.textOnPrimary }}>Open rental property</Text>
          </TouchableOpacity>
        )}
        {assetsOn && linkedAsset !== undefined && canonicalCategory(expense.category) === "Equipment & Tools" && expense.is_deductible && (
          <View style={{ marginBottom: space.md }}>
            <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
              {linkedAsset
                ? `Claimed over the years on Things you own, as ${linkedAsset.name}. It is not claimed in full here.`
                : Number(expense.amount) >= 7000
                  ? "Items of R7,000 or more are claimed over the years they last, not all at once. Add it to Things you own to claim it the right way."
                  : "If this lasts for years, you can add it to Things you own. Items under R7,000 are still claimed in full this year."}
            </Text>
            <TouchableOpacity
              onPress={() =>
                router.push(
                  (linkedAsset ? { pathname: "/asset-form", params: { id: linkedAsset.id } } : { pathname: "/asset-form", params: { expenseId: expense.id } }) as any,
                )
              }
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.pill,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ ...typography.mBtn, color: colour.text }}>{linkedAsset ? "Open in Things you own" : "Add to Things you own"}</Text>
            </TouchableOpacity>
          </View>
        )}
        {isPayrollCost && (
          <View style={{ marginBottom: space.md }}>
            <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
              Made from your payroll. To change or remove it, change that month&apos;s payroll.
            </Text>
            <TouchableOpacity
              onPress={() => router.push(payrollHref as any)}
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.pill,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ ...typography.mBtn, color: colour.text }}>Open payroll</Text>
            </TouchableOpacity>
          </View>
        )}
        {!isWearAndTear && !isRentalCost && !isPayrollCost && (<>
        <TouchableOpacity
          onPress={() => router.push(`/edit-expense?id=${expense.id}` as any)}
          style={{
            backgroundColor: colour.primary,
            borderRadius: radius.pill,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
          }}
        >
          <Text style={{ ...typography.mBtn, color: colour.textOnPrimary }}>
            Edit expense
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setShowConvertConfirm(true)}
          disabled={converting}
          style={{
            borderRadius: radius.pill,
            borderWidth: 1.5,
            borderColor: colour.primary,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
            flexDirection: "row",
            gap: space.sm,
          }}
        >
          {converting ? (
            <ActivityIndicator color={colour.primary} />
          ) : (
            <>
              <IconSymbol name="arrow.left.arrow.right" size={16} color={colour.primary} />
              <Text style={{ ...typography.mBtn, color: colour.primary }}>
                Reclassify as income
              </Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDelete}
          disabled={deleting}
          style={{
            borderRadius: radius.pill,
            borderWidth: 1.5,
            borderColor: colour.danger,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {deleting ? (
            <ActivityIndicator color={colour.danger} />
          ) : (
            <Text style={{ ...typography.mBtn, color: colour.danger }}>
              Delete expense
            </Text>
          )}
        </TouchableOpacity>
        </>)}
      </ScrollView>
      <ConfirmModal
        visible={showDeleteConfirm}
        title="Delete expense"
        message="This expense will be permanently removed. This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        onConfirm={confirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
      <ConfirmModal
        visible={showConvertConfirm}
        title="Reclassify as income?"
        message="This will remove the expense record and create a new income entry with the same amount and date."
        confirmLabel="Convert"
        cancelLabel="Cancel"
        onConfirm={confirmConvertToIncome}
        onCancel={() => setShowConvertConfirm(false)}
        icon="arrow.left.arrow.right"
      />
      <MXTabBar />
    </SafeAreaView>
  );
}
