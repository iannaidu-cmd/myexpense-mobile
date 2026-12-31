import { trackFirstAction } from "@/services/funnelService";
import { logExpenseCreated, logFirstReceiptScanned } from "@/lib/analytics";
import { showNotice } from "@/components/NoticeHost";
import { InfoBanner } from "@/components/InfoBanner";
import { SarsFieldPicker } from "@/components/SarsFieldPicker";
import { sarsFieldTypes, validSarsField } from "@/lib/itr12Summary";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SuccessModal } from "@/components/SuccessModal";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { CATEGORIES , categoriesForWorkspace } from "@/constants/categories";
import { isEnabled } from "@/lib/featureFlags";
import { getActiveCompanyId } from "@/lib/workspace";
import { expenseService } from "@/services/expenseService";
import { useAuthStore } from "@/stores/authStore";
import { floorRatio, useHomeOfficeStore } from "@/stores/homeOfficeStore";
import { isHomeOfficeCategory } from "@/lib/homeOffice";
import { ConfirmModal } from "@/components/ConfirmModal";
import { useVehicleStore } from "@/stores/vehicleStore";
import { colour, radius, space, typography } from "@/tokens";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate, isValidISODate, localISODate } from "@/lib/dateInput";
import { taxYearForDate } from "@/lib/taxRules";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Derived from shared canonical list — do not define names inline here.
// A bad debt isn't a receipt: it's made on the Bad debt screen (F12).
const CATEGORIES_FOR_PICKER_FOR = (companyOpen: boolean) => categoriesForWorkspace(companyOpen, isEnabled("phase2_breaks"), { badDebts: false }).map((c) => ({
  name: c.label,
  code: c.code,
  deductible: c.deductible,
  examples: c.examples,
}));

const LOW_CONFIDENCE_THRESHOLD = 0.7;

// Categories where only the home-office floor-area ratio is claimable —
// mirrors add-expense-manual.tsx so a scanned receipt is deducted the same
// way as one entered manually, instead of claiming the full receipt total.

function fieldBorderColour(isOcr: boolean, isLowConf: boolean): string {
  if (!isOcr) return colour.border;
  if (isLowConf) return colour.danger;
  return colour.primary;
}

function FieldLabel({
  label,
  extracted,
  lowConfidence,
}: {
  label: string;
  extracted?: boolean;
  lowConfidence?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginBottom: space.xs,
      }}
    >
      <Text
        style={{
          ...typography.labelS,
          color: colour.textSub,
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      {extracted && !lowConfidence && (
        <View
          style={{
            marginLeft: space.xs,
            backgroundColor: colour.white,
            borderWidth: 1,
            borderColor: colour.border,
            borderRadius: 4,
            paddingHorizontal: 5,
            paddingVertical: 1,
          }}
        >
          <Text style={{ fontSize: 9, fontWeight: "700", color: colour.primary }}>
            Auto
          </Text>
        </View>
      )}
      {extracted && lowConfidence && (
        <View
          style={{
            marginLeft: space.xs,
            backgroundColor: colour.dangerBg,
            borderRadius: 4,
            paddingHorizontal: 5,
            paddingVertical: 1,
          }}
        >
          <Text
            style={{ fontSize: 9, fontWeight: "700", color: colour.danger }}
          >
            Check
          </Text>
        </View>
      )}
    </View>
  );
}

export default function ReceiptReviewScreen() {
  // C11: the company list while a company is open.
  const CATEGORIES_FOR_PICKER = CATEGORIES_FOR_PICKER_FOR(!!getActiveCompanyId());
  const router = useRouter();
  const { user } = useAuthStore();
  const params = useLocalSearchParams<{
    receiptUrl: string;
    storagePath: string;
    vendor: string;
    amount: string;
    date: string;
    vatAmount: string;
    category: string;
    notes: string;
    vendorConf: string;
    amountConf: string;
    dateConf: string;
    vatAmountConf: string;
    categoryConf: string;
  }>();

  const [expenseType, setExpenseType] = useState<"business" | "personal">(
    "business",
  );
  const [amount, setAmount] = useState(params.amount ?? "");
  const [vendor, setVendor] = useState(params.vendor ?? "");
  // The scanned date if it's a real YYYY-MM-DD date, otherwise today (local
  // time, not UTC, which is still yesterday before 02:00 in SA).
  const [date, setDate] = useState(() =>
    isoToDisplayDate(params.date && isValidISODate(params.date) ? params.date : localISODate(new Date())),
  );
  const [vatAmount, setVatAmount] = useState(params.vatAmount ?? "");
  const [category, setCategory] = useState(params.category ?? "");
  // ITR12 field for Professional Fees / Home Office (see SarsFieldPicker).
  const [sarsField, setSarsField] = useState<string | null>(null);
  const [notes, setNotes] = useState(params.notes ?? "");
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successVisible, setSuccessVisible] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const { setting: homeOfficeSetting, isLoaded: homeOfficeLoaded, load: loadHomeOffice } = useHomeOfficeStore();
  useEffect(() => { if (user) loadHomeOffice(user.id); }, [user]);
  const [showSetupPrompt, setShowSetupPrompt] = useState(false);

  const selectedCat = CATEGORIES_FOR_PICKER.find((c) => c.name === category);

  // Personal toggle overrides category deductibility
  const isDeductible =
    expenseType === "business" ? (selectedCat?.deductible ?? false) : false;

  const isHomeOfficeCat = expenseType === "business" && isHomeOfficeCategory(category);
  const homeOfficeRatio = homeOfficeSetting ? floorRatio(homeOfficeSetting) : 1;

  // Vehicle costs are saved at their full cost; the logbook share is applied
  // wherever they are claimed (lib/vehicleClaim.ts). Linked to the vehicle
  // when there's only one, so its own logbook % is used.
  const isVehicleCat = expenseType === "business" && category === "Vehicle Expenses";
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  // Phone costs only count at the work share. Scans used to save them at 100%.
  const isPhoneCat =
    expenseType === "business" && (category === "Telephone & Internet" || category === "Telephone & Cell");
  const [phoneWorkPct, setPhoneWorkPct] = useState("");
  const phonePctValue = parseFloat(phoneWorkPct);
  const phonePctValid = !Number.isNaN(phonePctValue) && phonePctValue >= 0 && phonePctValue <= 100;
  const phoneRatio = phonePctValid ? phonePctValue / 100 : 0;
  // Only a complete date picks the tax year; until then, use today's.
  const typedIso = displayDateToISO(date);
  const receiptTaxYear = taxYearForDate(
    /^\d{4}-\d{2}-\d{2}$/.test(typedIso) ? typedIso : localISODate(new Date()),
  );
  useEffect(() => {
    if (!isVehicleCat || !user) return;
    let cancelled = false;
    (async () => {
      try {
        await useVehicleStore.getState().load(user.id, receiptTaxYear, true);
        const inUse = useVehicleStore.getState().vehicles.filter((v) => !v.isArchived);
        if (!cancelled) setVehicleId(inUse.length === 1 ? inUse[0].id : null);
      } catch { /* not linked to a vehicle: the overall logbook % applies */ }
    })();
    return () => { cancelled = true; };
  }, [isVehicleCat, user, receiptTaxYear]);

  const canSave = !!amount && parseFloat(amount) > 0 && !!vendor && !!category && (!isPhoneCat || phonePctValid);
  const hasReceipt = !!params.storagePath && params.storagePath !== "";

  const ocrFields = {
    vendor: !!params.vendor,
    amount: !!params.amount,
    date: !!params.date,
    vatAmount: !!params.vatAmount,
    category: !!params.category,
    notes: !!params.notes,
  };

  const conf = {
    vendor: parseFloat(params.vendorConf ?? "1"),
    amount: parseFloat(params.amountConf ?? "1"),
    date: parseFloat(params.dateConf ?? "1"),
    vatAmount: parseFloat(params.vatAmountConf ?? "1"),
    category: parseFloat(params.categoryConf ?? "1"),
  };

  const lowConf = {
    vendor: ocrFields.vendor && conf.vendor < LOW_CONFIDENCE_THRESHOLD,
    amount: ocrFields.amount && conf.amount < LOW_CONFIDENCE_THRESHOLD,
    date: ocrFields.date && conf.date < LOW_CONFIDENCE_THRESHOLD,
    vatAmount: ocrFields.vatAmount && conf.vatAmount < LOW_CONFIDENCE_THRESHOLD,
    category: ocrFields.category && conf.category < LOW_CONFIDENCE_THRESHOLD,
  };

  const anyOcr = Object.values(ocrFields).some(Boolean);
  const anyLowConf = Object.values(lowConf).some(Boolean);

  const handleSave = async (skipSetupPrompt = false) => {
    if (!canSave || !user) return;
    if (!isValidISODate(displayDateToISO(date.trim()))) {
      showNotice({ title: "Check the date", message: `Enter the date as day/month/year, for example ${isoToDisplayDate(localISODate(new Date()))}.` });
      return;
    }
    // Without a setup we'd claim 100%. Rows saved anyway keep gross_amount and
    // business_use_pct 100, so saving the setup later can update them.
    if (!skipSetupPrompt && isHomeOfficeCat && homeOfficeLoaded && !homeOfficeSetting) {
      setShowSetupPrompt(true);
      return;
    }
    setSaving(true);
    try {
      let receiptUrl: string | undefined;
      if (params.storagePath) {
        const { supabase } = await import("@/lib/supabase");
        // 7-day TTL — long enough to survive offline review, short enough to limit exposure
        const { data: signedData } = await supabase.storage
          .from("receipts")
          .createSignedUrl(params.storagePath, 60 * 60 * 24 * 7);
        receiptUrl = signedData?.signedUrl ?? undefined;
      }

      const rawAmount = parseFloat(amount);
      const share = isHomeOfficeCat ? homeOfficeRatio : isPhoneCat ? phoneRatio : 1;
      const apportioned = isHomeOfficeCat || isPhoneCat;
      const savedAmount = apportioned ? parseFloat((rawAmount * share).toFixed(2)) : rawAmount;
      const expenseDateIso = displayDateToISO(date.trim());

      await expenseService.addExpense(user.id, {
        vendor: vendor.trim(),
        amount: savedAmount,
        category,
        itr12_code:
          expenseType === "personal" ? null : (selectedCat?.code ?? null),
        tax_year: taxYearForDate(expenseDateIso),
        expense_date: expenseDateIso,
        is_deductible: isDeductible,
        vat_amount: vatAmount ? parseFloat(vatAmount) : undefined,
        notes: notes.trim() || undefined,
        receipt_url: receiptUrl,
        storage_path: params.storagePath || undefined,
        gross_amount: apportioned ? rawAmount : null,
        business_use_pct: apportioned ? parseFloat((share * 100).toFixed(2)) : null,
        vehicle_id: isVehicleCat ? vehicleId : null,
        sars_field: sarsFieldTypes(category)
          ? validSarsField(category, sarsField) ?? sarsFieldTypes(category)![0].field
          : null,
      });

      if (params.storagePath) {
        const { supabase } = await import("@/lib/supabase");
        await supabase
          .from("receipts")
          .update({ ocr_status: "done" })
          .eq("storage_path", params.storagePath);
      }

      setSuccessMessage(`${vendor} — R ${savedAmount.toLocaleString("en-ZA", { minimumFractionDigits: 2 })} saved${hasReceipt ? " with receipt" : ""}.`);
      trackFirstAction("receipt_scan");
      logExpenseCreated("receipt_scan");
      logFirstReceiptScanned();
      setSuccessVisible(true);
    } catch {
      showNotice({ title: "Couldn't save this receipt", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.background }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader
        title="Confirm details"
        subtitle={
          anyOcr
            ? anyLowConf
              ? "Some fields need your attention — please review carefully"
              : "Details extracted — please verify before saving"
            : hasReceipt
              ? "Receipt uploaded · Fill in the expense details"
              : "No receipt · Enter details manually"
        }
        showBack
        backLabel="Review receipt"
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
      <ScrollView
        style={{
          flex: 1,
          backgroundColor: colour.background,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
        }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 120 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Receipt preview */}
        {hasReceipt && (
          <View
            style={{
              marginBottom: space.lg,
              borderRadius: radius.lg,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: colour.borderLight,
            }}
          >
            <Image
              source={{ uri: decodeURIComponent(params.receiptUrl) }}
              style={{ width: "100%", height: 180 }}
              resizeMode="cover"
            />
            <View
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                padding: space.sm,
                flexDirection: "row",
                alignItems: "center",
                gap: space.xs,
              }}
            >
              <IconSymbol name="doc.text.fill" size={14} color={colour.primary} />
              <Text
                style={{
                  ...typography.bodyXS,
                  color: colour.primary,
                  fontWeight: "600",
                }}
              >
                Receipt uploaded ·{" "}
                {anyOcr
                  ? "Details auto-filled below"
                  : "Fill in details manually"}
              </Text>
            </View>
          </View>
        )}

        {/* Low confidence warning */}
        {anyLowConf && (
          <View
            style={{
              backgroundColor: colour.dangerBg,
              borderRadius: radius.md,
              padding: space.md,
              marginBottom: space.md,
              flexDirection: "row",
              gap: space.sm,
            }}
          >
            <IconSymbol name="exclamationmark.triangle.fill" size={16} color={colour.danger} />
            <Text
              style={{
                ...typography.bodyXS,
                color: colour.danger,
                flex: 1,
                lineHeight: 18,
              }}
            >
              Fields marked <Text style={{ fontWeight: "700" }}>Check</Text> had
              low OCR confidence. Please review them carefully before saving.
            </Text>
          </View>
        )}

        {/* Form */}
        <View
          style={{
            backgroundColor: colour.white,
            borderRadius: radius.lg,
            padding: space.lg,
            borderWidth: 1,
            borderColor: colour.borderLight,
            marginBottom: space.md,
          }}
        >
          <Text
            style={{
              ...typography.bodyM,
              fontWeight: "700",
              color: colour.text,
              marginBottom: space.lg,
            }}
          >
            Expense details
          </Text>

          {/* Business / Personal toggle */}
          <Text
            style={{
              ...typography.labelS,
              color: colour.textSub,
              letterSpacing: 0.5,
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
                    color:
                      expenseType === t ? colour.onPrimary : colour.textSub,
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
          <FieldLabel
            label="Amount (ZAR) *"
            extracted={ocrFields.amount}
            lowConfidence={lowConf.amount}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              borderBottomWidth: 1.5,
              borderBottomColor: fieldBorderColour(
                ocrFields.amount,
                lowConf.amount,
              ),
              marginBottom: space.lg,
              backgroundColor: lowConf.amount
                ? colour.dangerBg
                : "transparent",
              borderRadius: lowConf.amount ? 4 : 0,
              paddingHorizontal: lowConf.amount ? space.xs : 0,
            }}
          >
            <Text
              style={{
                ...typography.bodyL,
                color: colour.textSub,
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
                color: colour.text,
                paddingVertical: space.sm,
              }}
            />
          </View>

          {/* Vendor */}
          <FieldLabel
            label="Vendor / supplier *"
            extracted={ocrFields.vendor}
            lowConfidence={lowConf.vendor}
          />
          <TextInput
            value={vendor}
            onChangeText={setVendor}
            placeholder="e.g. Engen, Telkom, Checkers"
            placeholderTextColor={colour.textHint}
            style={{
              ...typography.bodyM,
              color: colour.text,
              borderBottomWidth: 1.5,
              borderBottomColor: fieldBorderColour(
                ocrFields.vendor,
                lowConf.vendor,
              ),
              paddingVertical: space.sm,
              marginBottom: space.lg,
              backgroundColor: lowConf.vendor
                ? colour.dangerBg
                : "transparent",
              borderRadius: lowConf.vendor ? 4 : 0,
              paddingHorizontal: lowConf.vendor ? space.xs : 0,
            }}
          />

          {/* Date */}
          <FieldLabel
            label="Date (DD/MM/YYYY)"
            extracted={ocrFields.date}
            lowConfidence={lowConf.date}
          />
          <TextInput
            value={date}
            onChangeText={(t) => setDate(formatDateInputDDMMYYYY(t))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            placeholderTextColor={colour.textHint}
            style={{
              ...typography.bodyM,
              color: colour.text,
              borderBottomWidth: 1.5,
              borderBottomColor: fieldBorderColour(
                ocrFields.date,
                lowConf.date,
              ),
              paddingVertical: space.sm,
              marginBottom: space.lg,
              backgroundColor: lowConf.date ? colour.dangerBg : "transparent",
              borderRadius: lowConf.date ? 4 : 0,
              paddingHorizontal: lowConf.date ? space.xs : 0,
            }}
          />

          {/* VAT */}
          <FieldLabel
            label="VAT amount (optional)"
            extracted={ocrFields.vatAmount}
            lowConfidence={lowConf.vatAmount}
          />
          <TextInput
            value={vatAmount}
            onChangeText={setVatAmount}
            placeholder="0.00"
            placeholderTextColor={colour.textHint}
            keyboardType="decimal-pad"
            style={{
              ...typography.bodyM,
              color: colour.text,
              borderBottomWidth: 1.5,
              borderBottomColor: fieldBorderColour(
                ocrFields.vatAmount,
                lowConf.vatAmount,
              ),
              paddingVertical: space.sm,
              marginBottom: space.lg,
            }}
          />

          {/* Category */}
          <FieldLabel
            label="ITR12 category *"
            extracted={ocrFields.category}
            lowConfidence={lowConf.category}
          />
          <TouchableOpacity
            onPress={() => setShowCatPicker((v) => !v)}
            style={{
              borderBottomWidth: 1.5,
              borderBottomColor: category
                ? fieldBorderColour(ocrFields.category, lowConf.category)
                : colour.border,
              paddingVertical: space.sm,
              marginBottom: space.xs,
              flexDirection: "row",
              justifyContent: "space-between",
              backgroundColor: lowConf.category
                ? colour.dangerBg
                : "transparent",
              borderRadius: lowConf.category ? 4 : 0,
              paddingHorizontal: lowConf.category ? space.xs : 0,
            }}
          >
            <Text
              style={{
                ...typography.bodyM,
                color: category ? colour.text : colour.textHint,
              }}
            >
              {category || "Select category…"}
            </Text>
            <Text style={{ color: colour.textSub }}>
              {showCatPicker ? "∨" : "›"}
            </Text>
          </TouchableOpacity>

          {selectedCat && (
            <View
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.sm,
                paddingHorizontal: space.sm,
                paddingVertical: 4,
                marginBottom: space.md,
                alignSelf: "flex-start",
              }}
            >
              <Text
                style={{
                  ...typography.bodyXS,
                  fontWeight: "700",
                  color: colour.text,
                }}
              >
                {expenseType === "personal" ? "N/A" : selectedCat.code} ·{" "}
                {isDeductible ? "Deductible ✓" : "Non-deductible"}
              </Text>
            </View>
          )}

          {isHomeOfficeCat && (
            <InfoBanner
              title={
                homeOfficeSetting
                  ? `We'll claim ${(homeOfficeRatio * 100).toFixed(1)}% based on your home office size`
                  : "Home office size not set up yet"
              }
              body={
                homeOfficeSetting
                  ? `Only the home office portion of this expense can be claimed (${homeOfficeSetting.officeM2}m² ÷ ${homeOfficeSetting.totalM2}m²).${amount && parseFloat(amount) > 0 ? ` Claimable amount: R ${Math.round(parseFloat(amount) * homeOfficeRatio).toLocaleString("en-ZA")}` : ""}`
                  : "Set up your home office size in Settings so we can calculate the claimable portion of this expense — until then the full amount will be saved."
              }
              style={{ marginBottom: space.md }}
            />
          )}

          {isVehicleCat && (
            <InfoBanner
              icon="car.fill"
              title="Claimed from your logbook"
              body="You can only claim the work part of a vehicle cost. We work it out from your mileage logbook: the km you log for work compared to all the km on your odometer this tax year. Save the full amount."
              style={{ marginBottom: space.md }}
            />
          )}

          {isPhoneCat && (
            <>
              <FieldLabel label="Work use %" />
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
                  marginBottom: space.xs,
                }}
              />
              <Text style={{ ...typography.bodyXS, color: colour.textSub, marginBottom: space.md }}>
                {phonePctValid && amount && parseFloat(amount) > 0
                  ? `You can claim the part of your phone use that is for work. Claimable amount: R ${Math.round(parseFloat(amount) * phoneRatio).toLocaleString("en-ZA")}`
                  : "You can claim the part of your phone use that is for work. Enter it from 0 to 100."}
              </Text>
            </>
          )}

          {showCatPicker && (
            <View style={{ marginBottom: space.md }}>
              {CATEGORIES_FOR_PICKER.map((cat) => (
                <TouchableOpacity
                  key={cat.name}
                  onPress={() => {
                    setCategory(cat.name);
                    setShowCatPicker(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...typography.bodyM, color: colour.text }}>
                      {cat.name}
                    </Text>
                    <Text
                      style={{ ...typography.bodyXS, color: colour.textSub }}
                    >
                      {cat.code}
                    </Text>
                    <Text
                      style={{ ...typography.bodyXS, color: colour.textSub, marginTop: 2 }}
                      numberOfLines={1}
                    >
                      {cat.examples}
                    </Text>
                  </View>
                  {category === cat.name && (
                    <Text style={{ color: colour.primary }}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}

          <SarsFieldPicker category={category} value={sarsField} onChange={setSarsField} />

          {/* Notes */}
          <FieldLabel label="Notes (optional)" extracted={ocrFields.notes} />
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Any additional notes…"
            placeholderTextColor={colour.textHint}
            multiline
            style={{
              ...typography.bodyM,
              color: colour.text,
              borderBottomWidth: 1.5,
              borderBottomColor: ocrFields.notes ? colour.primary : colour.border,
              paddingVertical: space.sm,
              minHeight: 60,
            }}
          />
        </View>

        {/* OCR legend */}
        {anyOcr && (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.md,
              padding: space.md,
              marginBottom: space.md,
              flexDirection: "row",
              gap: space.sm,
            }}
          >
            <IconSymbol name="star.fill" size={16} color={colour.primary} />
            <Text
              style={{
                ...typography.bodyXS,
                color: colour.primary,
                flex: 1,
                lineHeight: 18,
              }}
            >
              Fields marked <Text style={{ fontWeight: "700" }}>Auto</Text> were
              filled automatically with high confidence. Fields marked{" "}
              <Text style={{ fontWeight: "700", color: colour.danger }}>
                Check
              </Text>{" "}
              had lower confidence — please verify carefully.
            </Text>
          </View>
        )}

        {/* Save */}
        <TouchableOpacity
          onPress={() => handleSave()}
          disabled={!canSave || saving}
          style={{
            backgroundColor: canSave ? colour.primary : colour.border,
            borderRadius: radius.lg,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.sm,
          }}
        >
          {saving ? (
            <ActivityIndicator color={colour.onPrimary} />
          ) : (
            <Text
              style={{
                ...typography.btnL,
                color: canSave ? colour.onPrimary : colour.textSub,
              }}
            >
              {canSave ? "Save expense" : "Fill in required fields"}
            </Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.dismissTo("/(tabs)")}
          style={{ alignItems: "center", paddingVertical: space.sm }}
        >
          <Text style={{ ...typography.bodyS, color: colour.textSub }}>
            Discard & go home
          </Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
      <MXTabBar />

      <SuccessModal
        visible={successVisible}
        title="Expense saved"
        message={successMessage}
        primaryLabel="Go to dashboard"
        onPrimary={() => { setSuccessVisible(false); router.dismissTo("/(tabs)"); }}
      />

      <ConfirmModal
        visible={showSetupPrompt}
        title="Set up your home office first?"
        message="Without your office size we claim 100% of this expense. You can set it up now or save and update it later."
        confirmLabel="Set up now"
        cancelLabel="Save anyway"
        destructive={false}
        icon="house.fill"
        onConfirm={() => {
          setShowSetupPrompt(false);
          router.push("/home-office-setup" as any);
        }}
        onCancel={() => {
          setShowSetupPrompt(false);
          handleSave(true);
        }}
        onDismiss={() => setShowSetupPrompt(false)}
      />
    </SafeAreaView>
  );
}
