import { trackFunnel } from "@/services/funnelService";
import { logExpenseCreated } from "@/lib/analytics";
import { showNotice } from "@/components/NoticeHost";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SuccessModal } from "@/components/SuccessModal";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { CATEGORIES, NON_DEDUCTIBLE_LABEL } from "@/constants/categories";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import {
  logBankImport,
  ParsedTransaction,
  pickAndParseStatement,
} from "@/services/bankImportService";
import { taxYearForDate } from "@/lib/taxRules";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { INCOME_INCLUDES_VAT_LAST_KEY, vatInInclusive } from "@/lib/vat";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { scheduleBankImportReceiptReminder } from "@/services/notificationService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { floorRatio, useHomeOfficeStore } from "@/stores/homeOfficeStore";
import { apportion, isHomeOfficeCategory, pctFromRatio } from "@/lib/homeOffice";
import { colour, radius, space, typography } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";
import { guessSarsField } from "@/lib/itr12Summary";

// ─── Category picker modal ────────────────────────────────────────────────────

function CategoryPickerModal({
  visible,
  current,
  onSelect,
  onClose,
}: {
  visible: boolean;
  current: string;
  onSelect: (cat: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        style={{
          backgroundColor: colour.white,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
          maxHeight: "65%",
          paddingTop: space.md,
          paddingBottom: space.xl,
        }}
      >
        <View
          style={{
            width: 36,
            height: 4,
            borderRadius: 2,
            backgroundColor: colour.borderLight,
            alignSelf: "center",
            marginBottom: space.md,
          }}
        />
        <Text
          style={{
            ...typography.labelS,
            color: colour.textSub,
            letterSpacing: 0.5,
            paddingHorizontal: space.lg,
            marginBottom: space.sm,
          }}
        >
          SELECT CATEGORY
        </Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          {CATEGORIES.map((cat) => {
            const isSelected = cat.label === current;
            return (
              <TouchableOpacity
                key={cat.label}
                onPress={() => { onSelect(cat.label); onClose(); }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: space.lg,
                  paddingVertical: 12,
                  backgroundColor: colour.white,
                }}
              >
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: radius.md,
                    backgroundColor: isSelected ? colour.primary : colour.surface1,
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: space.md,
                  }}
                >
                  <IconSymbol
                    name={cat.icon as any}
                    size={14}
                    color={isSelected ? colour.white : colour.textSub}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: isSelected ? "600" : "400",
                      color: isSelected ? colour.primary : colour.text,
                    }}
                  >
                    {cat.label}
                  </Text>
                  {!cat.deductible && (
                    <Text style={{ fontSize: 11, color: colour.textHint }}>Not deductible</Text>
                  )}
                </View>
                {isSelected && (
                  <IconSymbol name="checkmark" size={14} color={colour.primary} />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─── Transaction row ──────────────────────────────────────────────────────────

function TransactionRow({
  tx,
  selected,
  onToggle,
  onCategoryPress,
  onToggleBusiness,
  showVat,
  includesVat,
  onToggleVat,
}: {
  tx: ParsedTransaction;
  selected: boolean;
  onToggle: () => void;
  onCategoryPress: () => void;
  onToggleBusiness: () => void;
  /** VAT vendors only: income rows can be marked as including VAT. */
  showVat: boolean;
  includesVat: boolean;
  onToggleVat: () => void;
}) {
  const cat = CATEGORIES.find((c) => c.label === tx.suggestedCategory);
  const isPersonal = tx.suggestedCategory === NON_DEDUCTIBLE_LABEL;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 12,
        paddingHorizontal: space.md,
        borderBottomWidth: 1,
        borderBottomColor: colour.borderLight,
        backgroundColor: selected ? colour.white : colour.surface1,
        opacity: selected ? 1 : 0.55,
      }}
    >
      {/* Checkbox */}
      <TouchableOpacity onPress={onToggle} style={{ marginRight: space.sm }} hitSlop={8}>
        <View
          style={{
            width: 20,
            height: 20,
            borderRadius: 4,
            borderWidth: 2,
            borderColor: selected ? colour.primary : colour.borderLight,
            backgroundColor: selected ? colour.primary : colour.white,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {selected && <IconSymbol name="checkmark" size={10} color={colour.white} />}
        </View>
      </TouchableOpacity>

      {/* Date + vendor + business toggle */}
      <View style={{ flex: 1, marginRight: space.sm }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }} numberOfLines={1}>
          {tx.vendor}
        </Text>
        <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 2 }}>
          {new Date(tx.date + "T00:00:00").toLocaleDateString("en-ZA", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </Text>
        {tx.type !== 'income' && (
          <TouchableOpacity
            onPress={onToggleBusiness}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 }}
            hitSlop={4}
          >
            <View
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                borderWidth: 1.5,
                borderColor: !isPersonal ? colour.primary : colour.borderLight,
                backgroundColor: !isPersonal ? colour.primary : colour.white,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {!isPersonal && <IconSymbol name="checkmark" size={8} color={colour.white} />}
            </View>
            <Text style={{ fontSize: 11, fontWeight: "600", color: !isPersonal ? colour.accentDeep : colour.textSub }}>
              Business
            </Text>
          </TouchableOpacity>
        )}
        {tx.type === 'income' && showVat && (
          <TouchableOpacity
            onPress={onToggleVat}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 }}
            hitSlop={4}
          >
            <View
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                borderWidth: 1.5,
                borderColor: includesVat ? colour.primary : colour.borderLight,
                backgroundColor: includesVat ? colour.primary : colour.white,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {includesVat && <IconSymbol name="checkmark" size={8} color={colour.white} />}
            </View>
            <Text style={{ fontSize: 11, fontWeight: "600", color: includesVat ? colour.accentDeep : colour.textSub }}>
              {includesVat ? `Includes VAT (R ${vatInInclusive(tx.amount).toFixed(2)})` : "Includes VAT"}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Amount */}
      <Text
        style={{
          fontSize: 13,
          fontWeight: "700",
          color: colour.text,
          marginRight: space.sm,
          minWidth: 72,
          textAlign: "right",
        }}
      >
        {tx.type === 'income' ? "+" : ""}R {tx.amount.toFixed(2)}
      </Text>

      {/* Category chip / Income badge */}
      {tx.type === 'income' ? (
        <View
          style={{
            backgroundColor: colour.white,
            borderWidth: 1,
            borderColor: colour.border,
            borderRadius: radius.pill,
            paddingHorizontal: 8,
            paddingVertical: 4,
            maxWidth: 120,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: "700", color: colour.text }}>
            Income
          </Text>
        </View>
      ) : (
        <TouchableOpacity
          onPress={onCategoryPress}
          style={{
            backgroundColor: colour.white,
            borderWidth: 1,
            borderColor: colour.border,
            borderRadius: radius.pill,
            paddingHorizontal: 8,
            paddingVertical: 4,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            maxWidth: 120,
          }}
        >
          {cat && (
            <IconSymbol
              name={cat.icon as any}
              size={10}
              color={isPersonal ? colour.textSub : colour.primary}
            />
          )}
          <Text
            style={{
              fontSize: 10,
              fontWeight: "600",
              color: isPersonal ? colour.textSub : colour.primary,
            }}
            numberOfLines={1}
          >
            {tx.suggestedCategory === NON_DEDUCTIBLE_LABEL ? "Personal" : tx.suggestedCategory}
          </Text>
          <IconSymbol
            name="chevron.down"
            size={8}
            color={isPersonal ? colour.textSub : colour.primary}
          />
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Idle / empty state ───────────────────────────────────────────────────────

function IdleState({ onPick, loading }: { onPick: () => void; loading: boolean }) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
      showsVerticalScrollIndicator={false}
    >
      {/* Hero */}
      <View
        style={{
          backgroundColor: colour.noir,
          borderRadius: radius.xl,
          padding: space.lg,
          marginBottom: space.lg,
          alignItems: "center",
        }}
      >
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: colour.primary,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
          }}
        >
          <IconSymbol name="tray.and.arrow.up.fill" size={24} color={colour.white} />
        </View>
        <Text
          style={{
            fontSize: 18,
            fontWeight: "700",
            color: colour.onNoir,
            textAlign: "center",
            marginBottom: space.xs,
          }}
        >
          Import bank statement
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: colour.textHint,
            textAlign: "center",
            lineHeight: 19,
          }}
        >
          Export a statement from your banking app, then import it here. We'll
          automatically categorise each debit transaction.
        </Text>

        <TouchableOpacity
          onPress={onPick}
          disabled={loading}
          style={{
            marginTop: space.md,
            backgroundColor: colour.primary,
            borderRadius: radius.md,
            paddingHorizontal: space.lg,
            paddingVertical: 12,
            flexDirection: "row",
            alignItems: "center",
            gap: space.sm,
          }}
        >
          {loading ? (
            <ActivityIndicator color={colour.white} size="small" />
          ) : (
            <IconSymbol name="doc.badge.plus" size={16} color={colour.white} />
          )}
          <Text style={{ fontSize: 14, fontWeight: "700", color: colour.white }}>
            {loading ? "Parsing…" : "Choose file"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Supported formats */}
      <View
        style={{
          backgroundColor: colour.white,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colour.borderLight,
          padding: space.md,
          marginBottom: space.md,
        }}
      >
        <Text
          style={{
            ...typography.labelS,
            color: colour.textSub,
            letterSpacing: 0.5,
            marginBottom: space.sm,
          }}
        >
          SUPPORTED FORMATS
        </Text>
        {[
          ["CSV (.csv)", "Comma-separated values — most common bank export"],
          ["OFX / QFX (.ofx, .qfx)", "Open Financial Exchange — downloadable from most SA banks"],
        ].map(([fmt, desc]) => (
          <View
            key={fmt}
            style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 8 }}
          >
            <IconSymbol name="doc.text.fill" size={13} color={colour.primary} style={{ marginTop: 1, marginRight: 8 } as any} />
            <View>
              <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>{fmt}</Text>
              <Text style={{ fontSize: 11, color: colour.textSub }}>{desc}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* Supported banks */}
      <View
        style={{
          backgroundColor: colour.white,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colour.borderLight,
          padding: space.md,
          marginBottom: space.md,
        }}
      >
        <Text
          style={{
            ...typography.labelS,
            color: colour.textSub,
            letterSpacing: 0.5,
            marginBottom: space.sm,
          }}
        >
          SUPPORTED BANKS
        </Text>
        {[
          "FNB",
          "ABSA",
          "Nedbank",
          "Standard Bank",
          "Capitec",
          "Investec",
          "Discovery Bank",
          "Other SA banks (CSV export)",
        ].map((bank) => (
          <View
            key={bank}
            style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}
          >
            <IconSymbol name="building.columns.fill" size={12} color={colour.textSub} style={{ marginRight: 8 } as any} />
            <Text style={{ fontSize: 13, color: colour.text }}>{bank}</Text>
          </View>
        ))}
      </View>

      {/* How-to */}
      <View
        style={{
          backgroundColor: colour.white,
          borderWidth: 1,
          borderColor: colour.border,
          borderRadius: radius.md,
          padding: space.md,
        }}
      >
        <Text
          style={{
            ...typography.labelS,
            color: colour.textSub,
            letterSpacing: 0.5,
            marginBottom: space.sm,
          }}
        >
          HOW TO EXPORT FROM YOUR BANK
        </Text>
        {[
          "FNB App → Account → Statements → Download (CSV or OFX)",
          "ABSA App → History → Export → CSV",
          "Nedbank App → Statements → Download statement",
          "Standard Bank → Transaction history → Export",
          "Capitec App → Statement → Share / Export",
        ].map((step, i) => (
          <Text
            key={i}
            style={{ fontSize: 12, color: colour.textSub, lineHeight: 18, marginBottom: 4 }}
          >
            {step}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

type FilterTab = "All" | "Deductible" | "Personal" | "Income";

export default function BankImportScreen() {
  const router = useRouter();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();
  const { setting: homeOfficeSetting, load: loadHomeOffice } = useHomeOfficeStore();
  useEffect(() => { if (user) loadHomeOffice(user.id); }, [user, loadHomeOffice]);
  const { activeTaxYear } = useExpenseStore();

  const [premiumChecked, setPremiumChecked] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);
  const [importLimitReached, setImportLimitReached] = useState(false);

  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);

  // Enforce the shared free-use cap once premium status is known. One import
  // session is one use, however many transactions it adds.
  // Fails open on a count-check error — a network blip shouldn't block an import.
  useEffect(() => {
    if (!premiumChecked || !user || isPremium) return;
    countFreeUses(user.id)
      .then((count) => {
        if (count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "bank_import", limit: FREE_USE_LIMIT, count });
          setImportLimitReached(true);
        }
      })
      .catch(() => {})
      .finally(() => setFreeCountChecked(true));
  }, [premiumChecked, isPremium, user]);
  // Premium users are ready as soon as we know they're premium; free users
  // once their use count is in. Sticky once open (set during render, not in
  // an effect), so a premium status change mid-session can't pull the screen
  // back to the spinner or, on mileage, stop a trip in progress.
  const [importGateReady, setImportGateReady] = useState(false);
  if (!importGateReady && premiumChecked && !!user && (isPremium || freeCountChecked)) {
    setImportGateReady(true);
  }

  const [transactions, setTransactions] = useState<ParsedTransaction[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Phone costs only count at the work share; asked once for the whole import.
  const [phoneWorkPct, setPhoneWorkPct] = useState("");
  const phonePctValue = parseFloat(phoneWorkPct);
  const phonePctValid = !Number.isNaN(phonePctValue) && phonePctValue >= 0 && phonePctValue <= 100;
  const isPhoneCost = (t: ParsedTransaction) =>
    t.type !== "income" && t.isDeductible &&
    (t.suggestedCategory === "Telephone & Internet" || t.suggestedCategory === "Telephone & Cell");
  const selectedPhoneCount = transactions.filter((t) => selected.has(t.id) && isPhoneCost(t)).length;
  const phonePctMissing = selectedPhoneCount > 0 && !phonePctValid;
  const [pickerLoading, setPickerLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [importedCount, setImportedCount] = useState(0);
  const [importedIncomeCount, setImportedIncomeCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [filter, setFilter] = useState<FilterTab>("All");
  const [categoryPickerFor, setCategoryPickerFor] = useState<string | null>(null);
  // VAT vendors mark which deposits include VAT: local clients usually do,
  // overseas clients usually don't.
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatIncomeIds, setVatIncomeIds] = useState<Set<string>>(new Set());
  const [defaultIncludesVat, setDefaultIncludesVat] = useState(false);

  useEffect(() => {
    if (!user) return;
    profileService
      .getProfile(user.id)
      .then((p) => setVatRegistered(!!p?.vat_registered))
      .catch(() => {});
    AsyncStorage.getItem(INCOME_INCLUDES_VAT_LAST_KEY)
      .then((v) => setDefaultIncludesVat(v === "1"))
      .catch(() => {});
  }, [user]);

  const toggleIncomeVat = (id: string) => {
    setVatIncomeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const setAllIncomeVat = (on: boolean) => {
    setVatIncomeIds(on ? new Set(transactions.filter((t) => t.type === 'income').map((t) => t.id)) : new Set());
    AsyncStorage.setItem(INCOME_INCLUDES_VAT_LAST_KEY, on ? "1" : "0").catch(() => {});
  };

  const hasTransactions = transactions.length > 0;

  // ── File pick + parse ──────────────────────────────────────────────────────

  const handlePick = async () => {
    setPickerLoading(true);
    try {
      const parsed = await pickAndParseStatement();
      if (parsed === null) return; // user cancelled
      if (parsed.length === 0) {
        showNotice({
          title: "No transactions found",
          message: "We read the file but found no money going out. Make sure it's a bank statement (not an invoice) and that it includes payments you made.",
        });
        return;
      }
      setTransactions(parsed);
      // Select all by default
      setSelected(new Set(parsed.map((t) => t.id)));
      // Income starts from the vendor's last "Includes VAT" choice.
      setVatIncomeIds(
        defaultIncludesVat ? new Set(parsed.filter((t) => t.type === 'income').map((t) => t.id)) : new Set(),
      );
    } catch {
      showNotice({ title: "We couldn't read this file", message: "Try downloading your statement from your bank as a CSV file." });
    } finally {
      setPickerLoading(false);
    }
  };

  // ── Selection helpers ──────────────────────────────────────────────────────

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(transactions.map((t) => t.id)));
  const selectDeductible = () =>
    setSelected(new Set(transactions.filter((t) => t.isDeductible).map((t) => t.id)));

  // ── Category change ────────────────────────────────────────────────────────

  const updateCategory = (id: string, newCategory: string) => {
    const cat = CATEGORIES.find((c) => c.label === newCategory);
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, suggestedCategory: newCategory, isDeductible: cat?.deductible ?? false }
          : t,
      ),
    );
  };

  const toggleBusiness = (id: string) => {
    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const isPersonal = t.suggestedCategory === NON_DEDUCTIBLE_LABEL;
        if (isPersonal) {
          const firstBusiness = CATEGORIES.find((c) => c.deductible);
          return { ...t, suggestedCategory: firstBusiness?.label ?? t.suggestedCategory, isDeductible: true };
        }
        return { ...t, suggestedCategory: NON_DEDUCTIBLE_LABEL, isDeductible: false };
      }),
    );
  };

  // ── Import ─────────────────────────────────────────────────────────────────

  const handleImport = async () => {
    if (!user) return;
    const toImport = transactions.filter((t) => selected.has(t.id));
    if (phonePctMissing) {
      showNotice({ title: "How much of your phone is for work?", message: "Enter the work use % for your phone costs, from 0 to 100.", tone: "info" });
      return;
    }
    if (toImport.length === 0) {
      showNotice({ title: "Nothing selected", message: "Tick at least one transaction to import.", tone: "info" });
      return;
    }

    // Re-count at import time: the mount check runs once, so staying on this
    // screen could otherwise import past the cap. Fails open on a count error.
    if (!isPremium) {
      const count = await countFreeUses(user.id).catch(() => null);
      if (count !== null && count >= FREE_USE_LIMIT) {
        trackFunnel("limit_reached", { feature: "bank_import", limit: FREE_USE_LIMIT, count });
        setImportLimitReached(true);
        return;
      }
    }

    setImporting(true);
    try {
      const expenseEntries = toImport.filter((t) => t.type !== 'income');
      const incomeEntries = toImport.filter((t) => t.type === 'income');

      // Deduplicate expenses against existing records
      await expenseService.removeDuplicates(user.id, activeTaxYear);
      const existing = await expenseService.getAllExpenses(user.id);
      const existingKeys = new Set(
        // Full amount: a home office row's amount is only the claimable share,
        // so comparing it to the bank amount would import it again.
        existing.map((e) => `${e.vendor}|${Number(e.gross_amount ?? e.amount).toFixed(2)}|${e.expense_date}`),
      );
      // No setup yet: claim 100% but record it, so saving the setup later
      // can update these rows.
      const homeOfficeRatio = homeOfficeSetting ? floorRatio(homeOfficeSetting) : 1;
      const freshExpenses = expenseEntries.filter(
        (tx) => !existingKeys.has(`${tx.vendor}|${tx.amount.toFixed(2)}|${tx.date}`),
      );
      const skipped = expenseEntries.length - freshExpenses.length;

      if (freshExpenses.length === 0 && incomeEntries.length === 0) {
        showNotice({
          title: "Already imported",
          message: `${toImport.length === 1 ? "This transaction is" : `All ${toImport.length} transactions are`} already in your records.`,
          tone: "info",
        });
        return;
      }

      await Promise.all([
        ...freshExpenses.map((tx) => {
          const homeOffice = tx.isDeductible && isHomeOfficeCategory(tx.suggestedCategory);
          const phone = isPhoneCost(tx);
          const ratio = homeOffice ? homeOfficeRatio : phone ? phonePctValue / 100 : 1;
          const apportioned = homeOffice || phone;
          return expenseService.addExpense(user.id, {
            vendor: tx.vendor,
            amount: apportioned ? apportion(tx.amount, ratio) : tx.amount,
            category: tx.suggestedCategory,
            tax_year: taxYearForDate(tx.date),
            expense_date: tx.date,
            is_deductible: tx.isDeductible,
            notes: `Imported from bank statement`,
            gross_amount: apportioned ? tx.amount : null,
            business_use_pct: apportioned ? pctFromRatio(ratio) : null,
            sars_field: guessSarsField(tx.suggestedCategory, tx.vendor),
          });
        }),
        ...incomeEntries.map((tx) =>
          incomeService.addIncome(user.id, {
            amount: tx.amount,
            vat_amount: vatRegistered && vatIncomeIds.has(tx.id) ? vatInInclusive(tx.amount) : 0,
            source: tx.vendor,
            date: tx.date,
            description: 'Imported from bank statement',
            tax_year: taxYearForDate(tx.date),
          }),
        ),
      ]);
      await logBankImport(user.id).catch((e) => console.warn("logBankImport failed:", e.message));
      if (freshExpenses.length > 0) logExpenseCreated("bank_import", freshExpenses.length);
      // Imported rows never have receipts. One grouped nudge, not one per row.
      scheduleBankImportReceiptReminder(freshExpenses.filter((tx) => tx.isDeductible).length);
      setImportedCount(freshExpenses.length);
      setImportedIncomeCount(incomeEntries.length);
      setSkippedCount(skipped);
      setShowSuccess(true);
      setTransactions([]);
      setSelected(new Set());
      setVatIncomeIds(new Set());
      setFilter("All");
    } catch {
      showNotice({ title: "Couldn't import your transactions", message: "Please check your internet connection and try again." });
    } finally {
      setImporting(false);
    }
  };

  // ── Filtered list ──────────────────────────────────────────────────────────

  const filtered = transactions.filter((t) => {
    if (filter === "Deductible") return t.isDeductible && t.type !== 'income';
    if (filter === "Personal") return !t.isDeductible && t.type !== 'income';
    if (filter === "Income") return t.type === 'income';
    return true;
  });

  const selectedCount = transactions.filter((t) => selected.has(t.id)).length;
  const selectedTotal = transactions
    .filter((t) => selected.has(t.id))
    .reduce((sum, t) => sum + t.amount, 0);

  const activePickerTx = transactions.find((t) => t.id === categoryPickerFor);

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!importGateReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colour.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colour.primary} size="large" />
      </View>
    );
  }

  if (importLimitReached) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Import transactions" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Text style={{ ...typography.bodyM, fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12, textAlign: "center" }}>
            {FREE_USES_DONE_TITLE}
          </Text>
          <Text style={{ ...typography.bodyS, color: colour.textSub, textAlign: "center", marginBottom: 32 }}>
            {FREE_USES_DONE_MESSAGE}
          </Text>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "bank_import", action: "upgrade" });
              router.replace("/paywall-upgrade?from=bank_import_limit" as any);
            }}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 32 }}
          >
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>Upgrade to Pro</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "bank_import", action: "not_now" });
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
      <MXHeader title="Import transactions" showBack />

      {!hasTransactions ? (
        <IdleState onPick={handlePick} loading={pickerLoading} />
      ) : (
        <>
          {/* Summary bar */}
          <View
            style={{
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
              backgroundColor: colour.white,
              borderBottomWidth: 1,
              borderBottomColor: colour.borderLight,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1, marginRight: space.sm }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colour.text }}>
                {transactions.length} transactions found
              </Text>
              <Text style={{ fontSize: 11, color: colour.textSub }}>
                {selectedCount} selected · R{" "}
                {selectedTotal.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}
              </Text>
            </View>
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <TouchableOpacity onPress={selectDeductible}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: colour.primary }}>
                  Deductible only
                </Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 11, color: colour.borderLight }}>|</Text>
              <TouchableOpacity onPress={selectAll}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: colour.primary }}>
                  Select all
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Filter tabs */}
          <View
            style={{
              flexDirection: "row",
              paddingHorizontal: space.lg,
              paddingVertical: space.xs,
              backgroundColor: colour.background,
              borderBottomWidth: 1,
              borderBottomColor: colour.borderLight,
              gap: space.xs,
            }}
          >
            {(["All", "Deductible", "Personal", "Income"] as FilterTab[]).map((f) => (
              <TouchableOpacity
                key={f}
                onPress={() => setFilter(f)}
                style={{
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  borderRadius: radius.pill,
                  backgroundColor: filter === f ? colour.noir : colour.surface1,
                  borderWidth: 1,
                  borderColor: filter === f ? colour.noir : colour.borderLight,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: filter === f ? colour.onNoir : colour.textSub,
                  }}
                >
                  {f}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {vatRegistered && transactions.some((t) => t.type === 'income') && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: space.lg,
                paddingVertical: space.xs,
                backgroundColor: colour.background,
                borderBottomWidth: 1,
                borderBottomColor: colour.borderLight,
              }}
            >
              <Text style={{ fontSize: 11, color: colour.textSub, flex: 1 }}>
                Income from overseas clients usually has no VAT
              </Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <TouchableOpacity onPress={() => setAllIncomeVat(true)}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: colour.primary }}>All incl. VAT</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 11, color: colour.borderLight }}>|</Text>
                <TouchableOpacity onPress={() => setAllIncomeVat(false)}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: colour.primary }}>No VAT</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Transaction list */}
          <FlatList
            data={filtered}
            keyExtractor={(t) => t.id}
            renderItem={({ item }) => (
              <TransactionRow
                tx={item}
                selected={selected.has(item.id)}
                onToggle={() => toggleSelected(item.id)}
                onCategoryPress={() => setCategoryPickerFor(item.id)}
                onToggleBusiness={() => toggleBusiness(item.id)}
                showVat={vatRegistered}
                includesVat={vatIncomeIds.has(item.id)}
                onToggleVat={() => toggleIncomeVat(item.id)}
              />
            )}
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 120 }}
            ListEmptyComponent={
              <View style={{ padding: space.xl, alignItems: "center" }}>
                <IconSymbol name="tray" size={32} color={colour.textSub} />
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.md }}>
                  No {filter.toLowerCase()} transactions
                </Text>
              </View>
            }
          />

          {/* Import button */}
          <View
            style={{
              position: "absolute",
              bottom: 72,
              left: space.lg,
              right: space.lg,
              backgroundColor: colour.white,
              borderRadius: radius.md,
              shadowColor: colour.noir,
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.12,
              shadowRadius: 8,
              elevation: 6,
              overflow: "hidden",
            }}
          >
            {selectedPhoneCount > 0 && (
              <View style={{ paddingHorizontal: space.md, paddingTop: space.md }}>
                <Text style={{ ...typography.labelM, color: colour.textSecondary }}>
                  Work use % for {selectedPhoneCount === 1 ? "your phone cost" : `your ${selectedPhoneCount} phone costs`}
                </Text>
                <TextInput
                  value={phoneWorkPct}
                  onChangeText={setPhoneWorkPct}
                  placeholder="e.g. 60"
                  placeholderTextColor={colour.textHint}
                  keyboardType="decimal-pad"
                  style={{
                    ...typography.bodyL,
                    color: colour.text,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.border,
                    paddingVertical: space.sm,
                  }}
                />
                <Text style={{ ...typography.bodyXS, color: colour.textSub, marginTop: space.xs, marginBottom: space.sm }}>
                  You can claim the part of your phone use that is for work.
                </Text>
              </View>
            )}
            <TouchableOpacity
              onPress={handleImport}
              disabled={importing || selectedCount === 0 || phonePctMissing}
              style={{
                backgroundColor: selectedCount > 0 && !phonePctMissing ? colour.primary : colour.surface2,
                paddingVertical: 14,
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "center",
                gap: space.sm,
              }}
            >
              {importing ? (
                <ActivityIndicator color={colour.white} size="small" />
              ) : (
                <IconSymbol
                  name="tray.and.arrow.down.fill"
                  size={16}
                  color={selectedCount > 0 && !phonePctMissing ? colour.white : colour.textSub}
                />
              )}
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: "700",
                  color: selectedCount > 0 && !phonePctMissing ? colour.white : colour.textSub,
                }}
              >
                {importing
                  ? "Importing…"
                  : (() => {
                      const expCount = transactions.filter((t) => selected.has(t.id) && t.type !== 'income').length;
                      const incCount = transactions.filter((t) => selected.has(t.id) && t.type === 'income').length;
                      if (expCount > 0 && incCount > 0) return `Import ${expCount} expense${expCount !== 1 ? "s" : ""} + ${incCount} income`;
                      if (incCount > 0) return `Import ${incCount} income entr${incCount !== 1 ? "ies" : "y"}`;
                      return `Import ${expCount} expense${expCount !== 1 ? "s" : ""}`;
                    })()}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setTransactions([]);
                setSelected(new Set());
                setFilter("All");
              }}
              style={{ paddingVertical: 10, alignItems: "center" }}
            >
              <Text style={{ fontSize: 13, color: colour.textSub }}>Choose a different file</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Category picker modal */}
      {activePickerTx && (
        <CategoryPickerModal
          visible={!!categoryPickerFor}
          current={activePickerTx.suggestedCategory}
          onSelect={(cat) => updateCategory(activePickerTx.id, cat)}
          onClose={() => setCategoryPickerFor(null)}
        />
      )}

      {/* Success modal */}
      <SuccessModal
        visible={showSuccess}
        title="Import complete"
        message={[
          importedCount > 0 ? `${importedCount} expense${importedCount !== 1 ? "s" : ""} added to ${activeTaxYear}` : "",
          importedIncomeCount > 0 ? `${importedIncomeCount} income entr${importedIncomeCount !== 1 ? "ies" : "y"} saved` : "",
          skippedCount > 0 ? `${skippedCount} duplicate${skippedCount !== 1 ? "s" : ""} skipped` : "",
        ].filter(Boolean).join("\n")}
        primaryLabel="Done"
        onPrimary={() => {
          setShowSuccess(false);
          router.dismissTo("/(tabs)");
        }}
      />

      <MXTabBar />
    </SafeAreaView>
  );
}
