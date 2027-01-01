import { trackFirstAction } from "@/services/funnelService";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SuccessModal } from "@/components/SuccessModal";
import {
  validateAmount,
  validateDate,
  validateIncomeSource,
  validateNote,
} from "@/lib/validation";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate, localISODate } from "@/lib/dateInput";
import { isEnabled } from "@/lib/featureFlags";
import { classifyIncome } from "@/lib/itr12Summary";
import { INVESTMENT_SOURCES, LOCAL_DIVIDENDS_SOURCE, isOverseasSource } from "@/lib/investmentIncome";
import { taxYearForDate } from "@/lib/taxRules";
import { INCOME_INCLUDES_VAT_LAST_KEY, vatInInclusive } from "@/lib/vat";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, radius, space, typography } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

// ─── Income Categories ────────────────────────────────────────────────────────
const QUICK_PICKS = [
  { label: "Salary / Wage",   source: "Income of Employment (Salary / Wage)"          },
  { label: "Freelance",       source: "Fees from Companies / CC for Services Rendered" },
  { label: "Commission",      source: "Commission"                                      },
  { label: "Rental Income",   source: "Rental Income"                                  },
  { label: "Other",           source: "Other"                                           },
];

const FULL_CATEGORIES = [
  { label: "Commission"                                       },
  { label: "Consulting"                                       },
  { label: "Cost of Goods Sold"                              },
  { label: "Delivery Expenses"                               },
  { label: "Interest Received"                               },
  { label: "Petrol Allowance"                                },
  { label: "Car Allowance"                                   },
  { label: "Income of Employment (Salary / Wage)"            },
  { label: "Bonuses"                                         },
  { label: "Overtime"                                        },
  { label: "Fringe Benefits"                                 },
  { label: "Income or Profits (Beneficiary of a Trust)"     },
  { label: "Cell Phone Allowance"                            },
  { label: "Fees from Companies / CC for Services Rendered" },
  { label: "Investment Income"                               },
  { label: "Rental Income"                                   },
  { label: "Income of Royalties"                             },
  { label: "Annuities"                                       },
];

// C13: what a company earns. No salary, IRP5 or personal allowances: those
// are an individual's (ITR12). Sales, fees and commission count as company
// turnover (and can carry VAT); interest, rent and royalties are other income
// (lib/itr12Summary.ts classifyIncome).
const COMPANY_QUICK_PICKS = [
  { label: "Sales",             source: "Sales"             },
  { label: "Fees for services", source: "Fees for Services" },
  { label: "Interest received", source: "Interest Received" },
  { label: "Rental income",     source: "Rental Income"     },
  { label: "Other",             source: "Other"             },
];

const COMPANY_CATEGORIES = [
  { label: "Sales"             },
  { label: "Fees for Services" },
  { label: "Commission"        },
  { label: "Interest Received" },
  { label: "Rental Income"     },
  { label: "Income of Royalties" },
  { label: "Other"             },
];

const fmtR = (n: number) =>
  `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function FieldLabel({ label }: { label: string }) {
  return (
    <Text
      style={{
        ...typography.fieldLabel,
        color: colour.textSub,
        marginBottom: space.xs,
      }}
    >
      {label}
    </Text>
  );
}

function UnderlineInput({
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  keyboardType?: any;
  multiline?: boolean;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colour.textHint}
      keyboardType={keyboardType}
      multiline={multiline}
      textAlignVertical={multiline ? "top" : "auto"}
      style={{
        ...typography.bodyM,
        color: colour.text,
        borderBottomWidth: 1.5,
        borderBottomColor: colour.border,
        paddingBottom: space.sm,
        paddingTop: space.xxs,
        marginBottom: space.lg,
        minHeight: multiline ? 60 : undefined,
      }}
    />
  );
}

export default function AddIncomeScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;

  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(() => isoToDisplayDate(localISODate(new Date())));
  const [showFullList, setShowFullList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(isEditing);
  const [successVisible, setSuccessVisible] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [profileVatRegistered, setProfileVatRegistered] = useState(false);
  const [includesVat, setIncludesVat] = useState(false);
  // Phase 2 (F2): professional services tag, for the turnover tax check.
  const [professionalService, setProfessionalService] = useState(false);

  // C13: in a company workspace the form is the company's (the record is
  // saved with company_id by incomeService).
  const company = useActiveCompany();
  const quickPicks = company ? COMPANY_QUICK_PICKS : QUICK_PICKS;
  // SARS coverage: dividends and income from overseas, people only.
  const fullCategories = company
    ? COMPANY_CATEGORIES
    : isEnabled("phase2_breaks")
      ? [...FULL_CATEGORIES, ...INVESTMENT_SOURCES.map((label) => ({ label }))]
      : FULL_CATEGORIES;
  const [foreignTax, setForeignTax] = useState("");
  const askForeignTax = isEnabled("phase2_breaks") && !company && isOverseasSource(source);

  // Only VAT vendors charge VAT, so only they see the switch. A company is a
  // VAT vendor when it has a VAT number.
  useEffect(() => {
    if (!user) return;
    profileService
      .getProfile(user.id)
      .then((p) => setProfileVatRegistered(!!p?.vat_registered))
      .catch(() => {});
  }, [user]);
  const vatRegistered = company ? !!company.vat_number : profileVatRegistered;

  // New entries start from the last choice; edits use the saved entry.
  useEffect(() => {
    if (id) return;
    AsyncStorage.getItem(INCOME_INCLUDES_VAT_LAST_KEY)
      .then((v) => setIncludesVat(v === "1"))
      .catch(() => {});
  }, [id]);

  // Pre-fill form when editing
  useEffect(() => {
    if (!id) return;
    incomeService.getIncomeById(id).then((entry) => {
      setAmount(String(entry.amount));
      setSource(entry.source);
      setCategory(entry.category ?? "");
      setDescription(entry.description ?? "");
      setDate(isoToDisplayDate(entry.date));
      setIncludesVat(Number(entry.vat_amount ?? 0) > 0);
      setProfessionalService(entry.professional_service === true);
      setForeignTax(Number(entry.foreign_tax_paid ?? 0) > 0 ? String(entry.foreign_tax_paid) : "");
    }).catch(console.error).finally(() => setLoadingExisting(false));
  }, [id]);

  // Salary, rent, interest and the like never include VAT here
  // (lib/itr12Summary.ts classifyIncome), so the switch is for business income.
  const vatApplies = vatRegistered && !!source && classifyIncome({ source, category }) === "turnover";
  const parsedAmount = parseFloat(amount);
  const vatAmount = vatApplies && includesVat ? vatInInclusive(parsedAmount) : 0;

  // Only business income of a person (not a company) is tagged, and only in
  // builds with the Phase 2 tax breaks.
  const askProfessional = isEnabled("phase2_breaks") && !company && !!source && classifyIncome({ source, category }) === "turnover";
  const professionalField = askProfessional ? { professional_service: professionalService } : {};

  const canSave = !!amount && parseFloat(amount) > 0 && !!source;

  const selectSource = (s: string, label?: string) => {
    setSource(s);
    setCategory(label ?? s);
    setShowFullList(false);
  };

  const handleSave = async () => {
    if (!user) return;

    const incomeDate = displayDateToISO(date.trim());

    const amountErr = validateAmount(amount);
    const sourceErr = validateIncomeSource(source);
    const dateErr = validateDate(incomeDate, { fieldName: "Income date", allowFuture: false });
    const noteErr = validateNote(description);
    const foreignTaxNum = askForeignTax && foreignTax.trim() ? Number(foreignTax.replace(",", ".")) : 0;
    const foreignTaxErr = askForeignTax && foreignTax.trim() && (!Number.isFinite(foreignTaxNum) || foreignTaxNum < 0)
      ? "Tax taken off overseas must be a number."
      : askForeignTax && foreignTaxNum > parseFloat(amount)
        ? "Tax taken off overseas can't be more than the amount."
        : null;
    const firstErr = amountErr ?? sourceErr ?? dateErr ?? noteErr ?? foreignTaxErr;
    if (firstErr) {
      showNotice({ title: "Check your details", message: firstErr });
      return;
    }

    // Sent only for income from overseas, or to clear it when the source
    // changed away from one (phase2_breaks only).
    const foreignTaxField = askForeignTax
      ? { foreign_tax_paid: foreignTaxNum > 0 ? Math.round(foreignTaxNum * 100) / 100 : null }
      : isEnabled("phase2_breaks") && !company && isEditing
        ? { foreign_tax_paid: null }
        : {};
    setSaving(true);
    if (vatApplies) AsyncStorage.setItem(INCOME_INCLUDES_VAT_LAST_KEY, includesVat ? "1" : "0").catch(() => {});
    try {
      if (isEditing && id) {
        await incomeService.updateIncome(id, {
          amount: parseFloat(amount),
          // includesVat starts from the saved entry, so someone who has since
          // deregistered keeps the VAT they charged, worked out on the new
          // amount. Income that isn't business income never carries VAT.
          vat_amount:
            includesVat && classifyIncome({ source, category }) === "turnover"
              ? vatInInclusive(parsedAmount)
              : 0,
          source: source.trim(),
          description: description.trim() || undefined,
          date: incomeDate,
          tax_year: taxYearForDate(incomeDate),
          ...professionalField,
          ...foreignTaxField,
        });
        setSuccessMessage(`Income updated successfully.`);
      } else {
        await incomeService.addIncome(user.id, {
          amount: parseFloat(amount),
          vat_amount: vatAmount,
          source: source.trim(),
          category: category.trim() || undefined,
          description: description.trim() || undefined,
          date: incomeDate,
          tax_year: taxYearForDate(incomeDate),
          ...professionalField,
          ...foreignTaxField,
        });
        setAmount("");
        setForeignTax("");
        setProfessionalService(false);
        setSource("");
        setCategory("");
        setDescription("");
        setDate(isoToDisplayDate(new Date().toISOString().split("T")[0]));
        trackFirstAction("income");
        setSuccessMessage(`R ${parseFloat(amount).toLocaleString("en-ZA", { minimumFractionDigits: 2 })} from ${source} has been saved.`);
      }
      setSuccessVisible(true);
    } catch {
      showNotice({
        title: isEditing ? "Couldn't update this income" : "Couldn't save this income",
        message: "Please check your internet connection and try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loadingExisting) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Edit income" subtitle="Update your income entry" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colour.primary} size="large" />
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
        title={isEditing ? "Edit income" : "Add income"}
        subtitle={company
          ? `Money ${company.name} earned`
          : isEditing ? "Update your income entry" : "Track your earnings for ITR12"}
        showBack
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
      <ScrollView
        style={{ flex: 1, backgroundColor: colour.background }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space.xxxl }}
      >
        {/* Amount received hero */}
        <View
          style={{
            marginHorizontal: space.lg,
            marginTop: space.lg,
            marginBottom: space.md,
            backgroundColor: colour.white,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colour.border,
            padding: space.xl,
            alignItems: "center",
          }}
        >
          <Text
            style={{
              ...typography.eyebrow,
              color: colour.textSub,
              textTransform: "uppercase",
            }}
          >
            Amount received
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              gap: space.xs,
              marginTop: space.sm,
            }}
          >
            <Text
              style={{
                fontSize: 24,
                fontWeight: "600",
                color: amount ? colour.text : colour.textHint,
              }}
            >
              R
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0,00"
              placeholderTextColor={colour.textHint}
              keyboardType="decimal-pad"
              style={{
                ...typography.amountXL,
                fontSize: 44,
                lineHeight: 52,
                fontWeight: "800",
                letterSpacing: -2,
                color: amount ? colour.text : colour.textHint,
                minWidth: 120,
                textAlign: "center",
              }}
            />
          </View>
          <Text style={{ ...typography.mSub, color: colour.textSub, marginTop: space.sm }}>
            Gross, before any tax was taken off
          </Text>
        </View>

        {/* Quick pick */}
        <View
          style={{
            paddingHorizontal: space.lg,
            paddingTop: isEditing ? space.lg : 0,
            marginBottom: space.md,
          }}
        >
          <Text
            style={{
              ...typography.eyebrow,
              color: colour.textSub,
              textTransform: "uppercase",
              marginBottom: space.sm,
            }}
          >
            Quick select
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: space.sm }}>
              {quickPicks.map((q) => (
                <TouchableOpacity
                  key={q.label}
                  onPress={() => selectSource(q.source, q.label)}
                  style={{
                    paddingHorizontal: space.md,
                    paddingVertical: space.sm,
                    borderRadius: radius.pill,
                    backgroundColor:
                      source === q.source ? colour.primary : colour.surface2,
                    borderWidth: 1.5,
                    borderColor:
                      source === q.source ? colour.primary : colour.border,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.xs,
                  }}
                >
                  <Text
                    style={{
                      ...typography.fchipText,
                      color:
                        source === q.source ? colour.onPrimary : colour.text,
                    }}
                  >
                    {q.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>

        {/* Income details */}
        <View
          style={{
            marginHorizontal: space.lg,
            backgroundColor: colour.white,
            borderRadius: radius.card,
            padding: space.lg,
            borderWidth: 1,
            borderColor: colour.border,
            marginBottom: space.md,
          }}
        >
          <Text
            style={{
              ...typography.cardTitle,
              color: colour.text,
              marginBottom: space.lg,
            }}
          >
            Income details
          </Text>

          {/* Income source */}
          <FieldLabel label="Income source" />
          <TouchableOpacity
            onPress={() => setShowFullList((v) => !v)}
            style={{
              borderBottomWidth: 1.5,
              borderBottomColor: source ? colour.primary : colour.border,
              paddingBottom: space.sm,
              marginBottom: space.xs,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Text
              style={{
                flex: 1,
                ...typography.bodyM,
                color: source ? colour.text : colour.textHint,
              }}
            >
              {source || "Select income source…"}
            </Text>
            <Text style={{ color: colour.textSub, fontSize: 16 }}>
              {showFullList ? "∨" : "›"}
            </Text>
          </TouchableOpacity>

          {source && !company ? (
            <View
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.pill,
                paddingHorizontal: space.sm,
                paddingVertical: 4,
                marginBottom: space.md,
                alignSelf: "flex-start",
              }}
            >
              <Text
                style={{
                  ...typography.chipText,
                  color: colour.text,
                }}
              >
                ITR12 Income ✓
              </Text>
            </View>
          ) : null}

          {showFullList && (
            <View style={{ marginBottom: space.md }}>
              <Text
                style={{
                  ...typography.fieldLabel,
                  color: colour.textSub,
                  marginBottom: space.sm,
                }}
              >
                All categories
              </Text>
              {fullCategories.map((cat) => (
                <TouchableOpacity
                  key={cat.label}
                  onPress={() => selectSource(cat.label)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: space.md,
                    borderBottomWidth: 1,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colour.primary, marginRight: space.md }} />
                  <Text
                    style={{ flex: 1, ...typography.bodyM, color: colour.text }}
                  >
                    {cat.label}
                  </Text>
                  {source === cat.label && (
                    <Text style={{ color: colour.primary, fontWeight: "800" }}>
                      ✓
                    </Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}

          {vatApplies && (
            <View style={{ marginBottom: space.lg }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1, marginRight: space.md }}>
                  <Text style={{ ...typography.rowValue, color: colour.text }}>Includes VAT</Text>
                  <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 2 }}>
                    {company
                      ? "Switch on if the company charged VAT on this. Payments from overseas clients usually don't include VAT."
                      : "Switch on if you charged this client VAT. Payments from overseas clients usually don't include VAT."}
                  </Text>
                </View>
                <Switch
                  value={includesVat}
                  onValueChange={setIncludesVat}
                  trackColor={{ false: colour.border, true: colour.accent }}
                  thumbColor={colour.white}
                />
              </View>
              {includesVat && parsedAmount > 0 && (
                <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: space.sm }}>
                  {`VAT: ${fmtR(vatAmount)} · Income without VAT: ${fmtR(parsedAmount - vatAmount)}`}
                </Text>
              )}
            </View>
          )}

          {isEnabled("phase2_breaks") && !company && !isEditing && source === "Rental Income" && (
            <TouchableOpacity
              onPress={() => router.push("/rental-properties" as any)}
              accessibilityRole="button"
              style={{ marginBottom: space.lg }}
            >
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19 }}>
                Rent from a property you let out? Add it on <Text style={{ color: colour.primary, fontWeight: "700" }}>Rental property</Text> instead, so the property&apos;s costs come off it too.
              </Text>
            </TouchableOpacity>
          )}
          {isEnabled("phase2_breaks") && !company && source === LOCAL_DIVIDENDS_SOURCE && (
            <Text style={{ ...typography.hintText, color: colour.textSub, marginBottom: space.lg }}>
              Tax-free for you: the company already took off dividends tax. It still goes on your tax return. Shares listed in South Africa count here, even for an overseas company.
            </Text>
          )}
          {askForeignTax && (
            <View>
              <FieldLabel label="Tax taken off overseas (optional)" />
              <UnderlineInput
                value={foreignTax}
                onChangeText={setForeignTax}
                placeholder="0.00"
                keyboardType="decimal-pad"
              />
              <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: -space.sm, marginBottom: space.lg }}>
                {"In rand, as on your bank or broker statement. It comes off your South African tax, up to the tax on this income. Keep the statement as proof."}
              </Text>
            </View>
          )}
          {askProfessional && (
            <View style={{ marginBottom: space.lg }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1, marginRight: space.md }}>
                  <Text style={{ ...typography.rowValue, color: colour.text }}>For professional services</Text>
                  <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 2 }}>
                    Like consulting, IT, law, accounting or engineering. Used for the turnover tax check.
                  </Text>
                </View>
                <Switch
                  value={professionalService}
                  onValueChange={setProfessionalService}
                  trackColor={{ false: colour.border, true: colour.accent }}
                  thumbColor={colour.white}
                />
              </View>
            </View>
          )}

          <FieldLabel label="Date (DD/MM/YYYY)" />
          <UnderlineInput
            value={date}
            onChangeText={(t) => setDate(formatDateInputDDMMYYYY(t))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
          />

          <FieldLabel label="Description (optional)" />
          <UnderlineInput
            value={description}
            onChangeText={setDescription}
            placeholder="e.g. Invoice #001, monthly retainer…"
            multiline
          />
        </View>

        {/* IRP5 / employment income note (people only; a company has no IRP5) */}
        {!isEditing && !company && (
          <View
            style={{
              flexDirection: "row",
              gap: space.sm,
              marginHorizontal: space.lg,
              marginBottom: space.md,
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.note,
              padding: space.md,
            }}
          >
            <IconSymbol name="doc.text.fill" size={15} color={colour.primary} />
            <Text style={{ ...typography.noteText, color: colour.text, flex: 1 }}>
              <Text style={{ fontWeight: "700" }}>Adding IRP5 income? </Text>
              Use the IRP5 form instead so source codes and PAYE land on your ITR12.{" "}
              <Text
                style={{ fontWeight: "700", color: colour.accentDeep }}
                onPress={() => router.push("/add-irp5-income" as any)}
              >
                Open IRP5 form
              </Text>
            </Text>
          </View>
        )}

        {/* Save */}
        <TouchableOpacity
          onPress={handleSave}
          disabled={!canSave || saving}
          style={{
            marginHorizontal: space.lg,
            backgroundColor: canSave ? colour.primary : colour.border,
            borderRadius: radius.lg,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: !canSave && !isEditing ? space.xxs : space.sm,
          }}
        >
          {saving ? (
            <ActivityIndicator color={colour.onPrimary} />
          ) : (
            <Text
              style={{
                ...typography.mBtn,
                color: canSave ? colour.onPrimary : colour.textSub,
              }}
            >
              {isEditing ? "Save changes" : "Add income"}
            </Text>
          )}
        </TouchableOpacity>

        {!isEditing && !canSave && !saving && (
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: colour.textHint,
              textAlign: "center",
              marginBottom: space.sm,
            }}
          >
            Enter an amount and pick a source
          </Text>
        )}

        <TouchableOpacity
          onPress={() => safeBack(router)}
          style={{ alignItems: "center", paddingVertical: space.sm }}
        >
          <Text style={{ ...typography.bodyS, color: colour.textSub }}>
            Cancel
          </Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
      <MXTabBar />

      <SuccessModal
        visible={successVisible}
        title={isEditing ? "Income updated" : "Income saved"}
        message={successMessage}
        primaryLabel={isEditing ? "Back to details" : "Go to dashboard"}
        onPrimary={() => {
          setSuccessVisible(false);
          isEditing ? safeBack(router) : router.dismissTo("/(tabs)");
        }}
        secondaryLabel={isEditing ? undefined : "Add another"}
        onSecondary={isEditing ? undefined : () => setSuccessVisible(false)}
      />
    </SafeAreaView>
  );
}
