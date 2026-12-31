import { showNotice } from "@/components/NoticeHost";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SuccessModal } from "@/components/SuccessModal";
import { BAD_DEBTS_CATEGORY, CATEGORIES , categoriesForWorkspace } from "@/constants/categories";
import { isEnabled } from "@/lib/featureFlags";
import { getActiveCompanyId } from "@/lib/workspace";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate } from "@/lib/dateInput";
import {
  validateAmount,
  validateDate,
  validateNote,
  validateVendor,
} from "@/lib/validation";
import { expenseService } from "@/services/expenseService";
import { InfoBanner } from "@/components/InfoBanner";
import { SarsFieldPicker } from "@/components/SarsFieldPicker";
import { sarsFieldTypes, validSarsField } from "@/lib/itr12Summary";
import { apportion, formatRatio, isHomeOfficeCategory, pctFromRatio } from "@/lib/homeOffice";
import { useAuthStore } from "@/stores/authStore";
import { floorRatio, useHomeOfficeStore } from "@/stores/homeOfficeStore";
import { colour, radius, space, typography } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

// Derived from the shared canonical list — names must match add-expense-manual,
// receipt-review, and category-breakdown so a saved expense's category always
// resolves to the same picker entry (this list used to be a wholly separate,
// hand-written set of names that shared none with the canonical list).
// Bad debts (F12) is only listed for an expense saved as one: a new bad debt
// is made on the Bad debt screen, against an income entry.
const ITR12_CATEGORIES_FOR = (companyOpen: boolean, badDebts: boolean) => categoriesForWorkspace(companyOpen, isEnabled("phase2_breaks"), { badDebts }).map((c) => ({
  name: c.label,
  section: c.code,
  deductible: c.deductible,
  examples: c.examples,
}));

const isPhoneCategory = (c: string | null | undefined) => c === "Telephone & Internet" || c === "Telephone & Cell";

export default function EditExpenseScreen() {
  // C11: the company list while a company is open.
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [savedAsBadDebt, setSavedAsBadDebt] = useState(false);
  const ITR12_CATEGORIES = ITR12_CATEGORIES_FOR(!!getActiveCompanyId(), savedAsBadDebt);

  const [loadingExpense, setLoadingExpense] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successVisible, setSuccessVisible] = useState(false);
  const [error, setError] = useState("");

  const [expenseType, setExpenseType] = useState<"business" | "personal">(
    "business",
  );
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("");
  const [notes, setNotes] = useState("");
  // ITR12 field for Professional Fees / Home Office (see SarsFieldPicker).
  const [sarsField, setSarsField] = useState<string | null>(null);
  // % applied when the expense was first saved (null if never apportioned).
  const [businessUsePct, setBusinessUsePct] = useState<number | null>(null);
  // Work share for phone costs. Blank when it was never set (bank imports and
  // scans used to save phone costs at 100%).
  const [phonePct, setPhonePct] = useState("");
  // Category the expense was saved with, to spot moves into or out of home office.
  const [originalCategory, setOriginalCategory] = useState("");
  const [showCatModal, setShowCatModal] = useState(false);

  const { user } = useAuthStore();
  const { setting: homeOfficeSetting, load: loadHomeOffice } = useHomeOfficeStore();
  useEffect(() => { if (user) loadHomeOffice(user.id); }, [user, loadHomeOffice]);
  const homeOfficeRatio = homeOfficeSetting ? floorRatio(homeOfficeSetting) : 1;

  // Load existing expense on mount
  useEffect(() => {
    if (!id) return;
    expenseService
      .getExpenseById(id)
      .then((expense) => {
        setAmount(String(expense.amount));
        setVendor(expense.vendor ?? "");
        setDate(expense.expense_date ? isoToDisplayDate(expense.expense_date) : "");
        setCategory(expense.category ?? "");
        setSavedAsBadDebt(expense.category === BAD_DEBTS_CATEGORY && !getActiveCompanyId());
        setOriginalCategory(expense.category ?? "");
        setNotes(expense.notes ?? "");
        setSarsField(expense.sars_field ?? null);
        setBusinessUsePct(expense.business_use_pct != null ? Number(expense.business_use_pct) : null);
        setPhonePct(isPhoneCategory(expense.category) && expense.business_use_pct != null ? String(Number(expense.business_use_pct)) : "");
        // Derive toggle state from saved is_deductible flag
        setExpenseType(expense.is_deductible ? "business" : "personal");
        setLoadingExpense(false);
      })
      .catch((e) => {
        showNotice({ title: "Couldn't open this expense", message: "Please check your internet connection and try again." });
        setLoadingExpense(false);
      });
  }, [id]);

  const selectedCat = ITR12_CATEGORIES.find((c) => c.name === category);

  // Personal toggle overrides category deductibility
  const isDeductible =
    expenseType === "business" ? (selectedCat?.deductible ?? false) : false;

  // What gets saved for amount / gross_amount / business_use_pct. The amount
  // field shows the claimable figure, so the full amount is worked back from
  // the stored %. Moving into a home office category applies the floor %;
  // moving out restores the full amount. Other changes keep the old behaviour.
  const entered = parseFloat(amount);
  const fullAmount =
    businessUsePct != null && businessUsePct > 0
      ? parseFloat((entered / (businessUsePct / 100)).toFixed(2))
      : entered;
  const movedIntoHomeOffice = isHomeOfficeCategory(category) && !isHomeOfficeCategory(originalCategory);
  const movedOutOfHomeOffice = !isHomeOfficeCategory(category) && isHomeOfficeCategory(originalCategory);
  const isPhoneCat = expenseType === "business" && isPhoneCategory(category);
  const phonePctValue = parseFloat(phonePct);
  const phonePctValid = !Number.isNaN(phonePctValue) && phonePctValue >= 0 && phonePctValue <= 100;
  const amountFields = (): { amount: number; gross_amount?: number | null; business_use_pct?: number | null } => {
    if (isPhoneCat && phonePctValid) {
      return { amount: apportion(fullAmount, phonePctValue / 100), gross_amount: fullAmount, business_use_pct: phonePctValue };
    }
    if (movedIntoHomeOffice) {
      return { amount: apportion(fullAmount, homeOfficeRatio), gross_amount: fullAmount, business_use_pct: pctFromRatio(homeOfficeRatio) };
    }
    if (movedOutOfHomeOffice) {
      return { amount: fullAmount, gross_amount: null, business_use_pct: null };
    }
    return {
      amount: entered,
      // The amount here is the claimable (already apportioned) figure, so
      // keep the stored full amount in step with it.
      ...(businessUsePct != null && businessUsePct > 0 ? { gross_amount: fullAmount } : {}),
    };
  };

  const handleSave = async () => {
    const amountErr = validateAmount(amount);
    if (amountErr) { setError(amountErr); return; }

    if (!category) { setError("Category is required."); return; }

    const vendorErr = validateVendor(vendor);
    if (vendorErr) { setError(vendorErr); return; }

    const expenseDateIso = displayDateToISO(date);
    const dateErr = validateDate(expenseDateIso, { fieldName: "Expense date" });
    if (dateErr) { setError(dateErr); return; }

    const noteErr = validateNote(notes);
    if (noteErr) { setError(noteErr); return; }

    setError("");
    setSaving(true);
    try {
      await expenseService.updateExpense({
        id: id!,
        ...amountFields(),
        vendor: vendor.trim(),
        expense_date: expenseDateIso,
        category: category,
        itr12_code:
          expenseType === "personal" ? null : (selectedCat?.section ?? null),
        is_deductible: isDeductible,
        notes: notes.trim() || undefined,
        sars_field: sarsFieldTypes(category)
          ? validSarsField(category, sarsField) ?? sarsFieldTypes(category)![0].field
          : null,
      });
      setSuccessVisible(true);
    } catch (e: any) {
      setError(e.message ?? "Failed to save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loadingExpense) {
    return (
      <SafeAreaView
        edges={["top", "bottom"]}
        style={{
          flex: 1,
          backgroundColor: colour.primary,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={colour.onPrimary} size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader title="Update details" showBack />

      {/* Form */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
      <ScrollView
        style={{
          flex: 1,
          backgroundColor: colour.bgCard,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
        }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Business / Personal toggle */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          Expense type
        </Text>
        <View
          style={{
            flexDirection: "row",
            backgroundColor: colour.surface1,
            borderRadius: radius.md,
            padding: 3,
            marginBottom: space.lg,
          }}
        >
          {(["business", "personal"] as const).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => setExpenseType(t)}
              style={{
                flex: 1,
                paddingVertical: space.sm,
                borderRadius: radius.sm,
                backgroundColor:
                  expenseType === t ? colour.primary : "transparent",
                alignItems: "center",
              }}
            >
              <Text
                style={{
                  ...typography.labelM,
                  color: expenseType === t ? colour.onPrimary : colour.textSub,
                }}
              >
                {t === "business" ? "Business" : "Personal"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Personal notice */}
        {expenseType === "personal" && (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.note,
              padding: space.sm,
              marginBottom: space.lg,
            }}
          >
            <Text style={{ ...typography.bodyXS, color: colour.text }}>
              Personal expenses are not deductible and will not be included in
              your ITR12 calculations.
            </Text>
          </View>
        )}

        {/* Amount */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          Amount (ZAR) *
        </Text>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            borderBottomWidth: 1.5,
            borderBottomColor: colour.border,
            marginBottom: space.lg,
          }}
        >
          <Text
            style={{
              ...typography.bodyL,
              color: colour.textSecondary,
              marginRight: space.xs,
            }}
          >
            R
          </Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="0.00"
            placeholderTextColor={colour.textHint}
            keyboardType="decimal-pad"
            style={{
              ...typography.amountM,
              flex: 1,
              color: colour.textPrimary,
              paddingVertical: space.sm,
            }}
          />
        </View>

        {/* Category */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          ITR12 category *
        </Text>
        <TouchableOpacity
          onPress={() => setShowCatModal(true)}
          style={{
            borderBottomWidth: 1.5,
            borderBottomColor: category ? colour.primary : colour.border,
            paddingVertical: space.sm,
            marginBottom: space.lg,
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text
            style={{
              ...typography.bodyM,
              color: category ? colour.textPrimary : colour.textHint,
            }}
          >
            {category || "Select SARS ITR12 category"}
          </Text>
          <Text style={{ color: colour.textSecondary, fontSize: 18 }}>
            {String.fromCharCode(8250)}
          </Text>
        </TouchableOpacity>

        {/* Deductibility badge — reflects both toggle and category */}
        {selectedCat && (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.sm,
              padding: space.sm,
              marginBottom: space.lg,
            }}
          >
            <Text
              style={{
                ...typography.bodyS,
                color: colour.text,
              }}
            >
              {isDeductible ? "Deductible" : "Non-deductible"}{" "}
              {expenseType === "personal"
                ? "(personal expense)"
                : selectedCat.section}
            </Text>
          </View>
        )}

        {/* Home office share. Same message as manual add. */}
        {expenseType === "business" && isHomeOfficeCategory(category) && (
          <InfoBanner
            icon="house.fill"
            title={homeOfficeSetting ? `We'll claim ${formatRatio(homeOfficeRatio)} based on your home office size` : "Home office size not set up yet"}
            body={
              homeOfficeSetting
                ? `Your home office takes up ${formatRatio(homeOfficeRatio)} of your home (${homeOfficeSetting.officeM2}m² ÷ ${homeOfficeSetting.totalM2}m²).${
                    entered > 0
                      ? ` Claimable amount: R ${(movedIntoHomeOffice ? apportion(fullAmount, homeOfficeRatio) : entered).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : ""
                  }`
                : "We claim 100% until you set up your home office in the Me tab. Saving the setup later lets you update this expense."
            }
            style={{ marginBottom: space.lg }}
          />
        )}

        {/* Phone work share */}
        {isPhoneCat && (
          <View style={{ marginBottom: space.lg }}>
            <Text style={{ ...typography.labelM, color: colour.textSecondary, marginBottom: space.xs }}>
              Work use %
            </Text>
            <TextInput
              value={phonePct}
              onChangeText={setPhonePct}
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
            <Text style={{ ...typography.bodyXS, color: colour.textSub, marginTop: space.xs }}>
              {phonePctValid && fullAmount > 0
                ? `You can claim the part of your phone use that is for work. Claimable amount: R ${apportion(fullAmount, phonePctValue / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                : "You can claim the part of your phone use that is for work. Enter it from 0 to 100 so only that part is claimed."}
            </Text>
          </View>
        )}

        {/* Vendor */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          Vendor / supplier
        </Text>
        <TextInput
          value={vendor}
          onChangeText={setVendor}
          placeholder="e.g. Telkom SA"
          placeholderTextColor={colour.textHint}
          style={{
            ...typography.bodyM,
            color: colour.textPrimary,
            borderBottomWidth: 1.5,
            borderBottomColor: colour.border,
            paddingVertical: space.sm,
            marginBottom: space.lg,
          }}
        />

        {/* Date */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          Date (DD/MM/YYYY)
        </Text>
        <TextInput
          value={date}
          onChangeText={(t) => setDate(formatDateInputDDMMYYYY(t))}
          placeholder="DD/MM/YYYY"
          keyboardType="number-pad"
          placeholderTextColor={colour.textHint}
          style={{
            ...typography.bodyM,
            color: colour.textPrimary,
            borderBottomWidth: 1.5,
            borderBottomColor: colour.border,
            paddingVertical: space.sm,
            marginBottom: space.lg,
          }}
        />

        <SarsFieldPicker category={category} value={sarsField} onChange={setSarsField} />

        {/* Notes */}
        <Text
          style={{
            ...typography.labelM,
            color: colour.textSecondary,
            marginBottom: space.xs,
          }}
        >
          Notes (optional)
        </Text>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="Any additional notes..."
          placeholderTextColor={colour.textHint}
          multiline
          numberOfLines={3}
          style={{
            ...typography.bodyM,
            color: colour.textPrimary,
            borderBottomWidth: 1.5,
            borderBottomColor: colour.border,
            paddingVertical: space.sm,
            marginBottom: space["2xl"],
            minHeight: 72,
          }}
        />

        {/* Error */}
        {error ? (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.sm,
              padding: space.md,
              marginBottom: space.lg,
            }}
          >
            <Text style={{ ...typography.bodyS, color: colour.danger }}>
              {error}
            </Text>
          </View>
        ) : null}

        {/* Save */}
        <TouchableOpacity
          onPress={handleSave}
          disabled={saving}
          style={{
            backgroundColor: saving ? colour.border : colour.primary,
            borderRadius: radius.pill,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {saving ? (
            <ActivityIndicator color={colour.textOnPrimary} />
          ) : (
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>
              Save changes
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Category Modal */}
      <Modal
        visible={showCatModal}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colour.bgCard }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              padding: space.lg,
              borderBottomWidth: 1,
              borderBottomColor: colour.border,
            }}
          >
            <Text style={{ ...typography.h4, color: colour.textPrimary }}>
              Select category
            </Text>
            <TouchableOpacity onPress={() => setShowCatModal(false)}>
              <Text style={{ ...typography.labelM, color: colour.primary }}>
                Done
              </Text>
            </TouchableOpacity>
          </View>
          <FlatList
            data={ITR12_CATEGORIES}
            keyExtractor={(item) => item.name}
            renderItem={({ item }) => (
              <TouchableOpacity
                onPress={() => {
                  setCategory(item.name);
                  setShowCatModal(false);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: space.lg,
                  borderBottomWidth: 1,
                  borderBottomColor: colour.border,
                  backgroundColor: colour.bgCard,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{ ...typography.bodyM, color: colour.textPrimary }}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={{
                      ...typography.caption,
                      color: colour.textSecondary,
                    }}
                  >
                    {item.section} ·{" "}
                    {item.deductible ? "Deductible" : "Non-deductible"}
                  </Text>
                  <Text
                    style={{ ...typography.bodyXS, color: colour.textSub, marginTop: 2 }}
                    numberOfLines={1}
                  >
                    {item.examples}
                  </Text>
                </View>
                {category === item.name && (
                  <Text style={{ color: colour.primary, fontSize: 16 }}>✓</Text>
                )}
              </TouchableOpacity>
            )}
          />
        </SafeAreaView>
      </Modal>
      <MXTabBar />

      <SuccessModal
        visible={successVisible}
        title="Changes saved"
        message="Your expense has been updated."
        primaryLabel="Done"
        onPrimary={() => { setSuccessVisible(false); safeBack(router); }}
      />
    </SafeAreaView>
  );
}
