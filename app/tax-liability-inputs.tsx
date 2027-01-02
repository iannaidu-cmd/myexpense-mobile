import { showNotice } from "@/components/NoticeHost";
import { MXButton } from "@/components/MXButton";
import { MXHeader } from "@/components/MXHeader";
import { MXInput } from "@/components/MXInput";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { isEnabled } from "@/lib/featureFlags";
import { displayDateToISO, formatDateInputDDMMYYYY, isoToDisplayDate } from "@/lib/dateInput";
import { firstError, validateDateOfBirth, validateNonNegativeAmount } from "@/lib/validation";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { phase2Business, phase2LocalInterest, priorTaxYear, taxLiabilityService } from "@/services/taxLiabilityService";
import { STOCK_CATEGORY } from "@/constants/categories";
import { INTEREST_EXEMPTION_FROM_65, INTEREST_EXEMPTION_UNDER_65 } from "@/lib/taxRules";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { irp5TotalPAYE, useIRP5Store } from "@/stores/irp5Store";
import { deductionsFor, employeeEstimateAdjustments } from "@/services/travelClaimService";
import { colour, radius, space, typography } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const rand = (n: number) => `R ${n.toLocaleString("en-ZA")}`;

// ─── Tax Liability — Inputs ───────────────────────────────────────────────────
// Collects everything lib/taxLiability.ts needs beyond logged income/expenses:
// date of birth, other income, medical aid, retirement annuity contributions
// (pre-filled from the "Retirement Annuity" expense category if logged),
// and tax already paid. Date of birth / medical aid fields are the same
// Supabase profile columns as My Profile's "Tax profile" section — editing
// either place updates both.
// ───────────────────────────────────────────────────────────────────────────

interface LumpSumEntryState {
  id: number;
  amount: string;
  useActualTax: boolean;
  actualTax: string;
}

const emptyLumpSumEntry = (id: number): LumpSumEntryState => ({ id, amount: "", useActualTax: false, actualTax: "" });

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: colour.white,
        borderRadius: radius.card,
        padding: space.md,
        borderWidth: 1,
        borderColor: colour.borderLight,
        marginBottom: space.md,
        gap: space.sm,
      }}
    >
      <Text style={{ ...typography.cardTitle, color: colour.text }}>{title}</Text>
      {children}
    </View>
  );
}

// Collapsed-by-default accordion step, matching the mockup's staged wizard:
// a compact summary row (checkmark once filled, step number while empty) that
// expands to the full fields/hint on tap. Sections start expanded if empty,
// collapsed if already filled — same "done" signal the progress bar uses.
function AccordionSection({
  title,
  summary,
  done,
  stepNumber,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  summary?: string;
  done: boolean;
  stepNumber: number;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <View
      style={{
        backgroundColor: colour.white,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colour.borderLight,
        marginBottom: space.md,
        overflow: "hidden",
      }}
    >
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={0.7}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          padding: space.md,
          gap: space.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flex: 1 }}>
          <View
            style={{
              width: 26,
              height: 26,
              borderRadius: 13,
              backgroundColor: "transparent",
              borderWidth: 1,
              borderColor: colour.border,
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {done ? (
              <IconSymbol name="checkmark" size={12} color={colour.text} />
            ) : (
              <Text style={{ fontSize: 11, fontWeight: "800", color: colour.textSub }}>{stepNumber}</Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ ...typography.cardTitle, color: colour.text }}>{title}</Text>
            {!expanded && summary ? (
              <Text style={{ ...typography.aminiText, color: colour.textSub, marginTop: 2 }}>
                {summary}
              </Text>
            ) : null}
          </View>
        </View>
        {expanded ? (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.pill,
              paddingHorizontal: space.sm,
              paddingVertical: 4,
            }}
          >
            <Text style={{ ...typography.chipText, color: colour.text }}>Open</Text>
          </View>
        ) : (
          <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
        )}
      </TouchableOpacity>
      {expanded && (
        <View style={{ paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm }}>
          {children}
        </View>
      )}
    </View>
  );
}

export default function TaxLiabilityInputsScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [dateOfBirth, setDateOfBirth] = useState("");
  const [otherIncome, setOtherIncome] = useState("");
  const [medicalAidMonthly, setMedicalAidMonthly] = useState("");
  const [medicalAidDependants, setMedicalAidDependants] = useState(0);
  const [vatRegistered, setVatRegistered] = useState(false);
  const [raContributions, setRaContributions] = useState("");
  const [raPrefilled, setRaPrefilled] = useState(false);
  const [taxAlreadyPaid, setTaxAlreadyPaid] = useState("");
  const [paidPrefilled, setPaidPrefilled] = useState(false);
  const [lumpSumEntries, setLumpSumEntries] = useState<LumpSumEntryState[]>([emptyLumpSumEntry(0)]);
  const nextLumpSumId = useRef(1);
  const [priorLumpSums, setPriorLumpSums] = useState("");
  // Phase 2 (F12): last year's assessed loss, from the ITA34.
  const showLoss = isEnabled("phase2_breaks");
  const [assessedLoss, setAssessedLoss] = useState("");
  const [lossRingFenced, setLossRingFenced] = useState(false);
  // Interest earned in South Africa inside "Other income" (interest exemption).
  const [otherInterest, setOtherInterest] = useState("");
  // Stock on hand on the last day of the year (s22). Asked only when stock
  // was logged this year or there was stock on hand at the start of it.
  const [closingStock, setClosingStock] = useState("");
  const [openingStock, setOpeningStock] = useState(0);
  const [stockLogged, setStockLogged] = useState(0);

  // Accordion state for the staged wizard — starts expanded for whichever
  // sections are still empty, collapsed for ones already filled. Set once
  // after the initial load, not recomputed on every keystroke, so a section
  // doesn't collapse under the user's finger while they're still typing.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const expansionInitialised = useRef(false);
  const toggleSection = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const updateLumpSumEntry = useCallback((id: number, patch: Partial<LumpSumEntryState>) => {
    setLumpSumEntries((entries) => entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, []);
  const addLumpSumEntry = useCallback(() => {
    setLumpSumEntries((entries) => [...entries, emptyLumpSumEntry(nextLumpSumId.current++)]);
  }, []);
  const removeLumpSumEntry = useCallback((id: number) => {
    setLumpSumEntries((entries) => (entries.length <= 1 ? entries : entries.filter((e) => e.id !== id)));
  }, []);

  const { load: loadIRP5 } = useIRP5Store();

  const loadData = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    try {
      await loadIRP5();
      const profile = await profileService.getProfile(user.id);
      const vatRegistered = profile?.vat_registered ?? false;
      const [existing, breakdown] = await Promise.all([
        taxLiabilityService.getEstimate(user.id, activeTaxYear),
        expenseService.getByCategory(user.id, activeTaxYear, vatRegistered),
      ]);

      setDateOfBirth(profile?.date_of_birth ? isoToDisplayDate(profile.date_of_birth) : "");
      setMedicalAidMonthly(profile?.medical_aid_monthly ? String(profile.medical_aid_monthly) : "");
      setMedicalAidDependants(profile?.medical_aid_dependants ?? 0);
      setVatRegistered(profile?.vat_registered ?? false);
      if (showLoss) {
        setStockLogged(breakdown[STOCK_CATEGORY] ?? 0);
        const prior = await taxLiabilityService.getEstimate(user.id, priorTaxYear(activeTaxYear)).catch(() => null);
        setOpeningStock(Math.max(0, Number(prior?.closing_stock ?? 0)));
      }

      // IRP5 gross salary is already counted automatically (it's saved into
      // the income table when logged via Add IRP5 Income — see
      // app/add-irp5-income.tsx), but the PAYE withheld from it isn't pulled
      // in anywhere else, so it's the natural pre-fill source for "tax
      // already paid" — same idea as pre-filling RA from logged expenses.
      const payeFromIRP5 = irp5TotalPAYE(useIRP5Store.getState().entries, activeTaxYear);

      if (existing) {
        // Returning to edit a previously-calculated estimate — use its
        // saved values rather than re-deriving from expenses/IRP5.
        setOtherIncome(existing.other_taxable_income ? String(existing.other_taxable_income) : "");
        setRaContributions(
          existing.retirement_annuity_contributions ? String(existing.retirement_annuity_contributions) : "",
        );
        setTaxAlreadyPaid(existing.tax_already_paid ? String(existing.tax_already_paid) : "");

        const primaryEntry: LumpSumEntryState = {
          id: 0,
          amount: existing.retirement_severance_lump_sum ? String(existing.retirement_severance_lump_sum) : "",
          useActualTax: existing.actual_lump_sum_tax != null,
          actualTax: existing.actual_lump_sum_tax != null ? String(existing.actual_lump_sum_tax) : "",
        };
        const additionalEntries: LumpSumEntryState[] = (existing.additional_lump_sums ?? []).map((entry, i) => ({
          id: i + 1,
          amount: entry.grossAmount != null ? String(entry.grossAmount) : "",
          useActualTax: entry.actualTax != null,
          actualTax: entry.actualTax != null ? String(entry.actualTax) : "",
        }));
        nextLumpSumId.current = additionalEntries.length + 1;
        setLumpSumEntries([primaryEntry, ...additionalEntries]);

        setPriorLumpSums(
          existing.prior_retirement_severance_lump_sums ? String(existing.prior_retirement_severance_lump_sums) : "",
        );
        setAssessedLoss(existing.assessed_loss_brought_forward ? String(existing.assessed_loss_brought_forward) : "");
        setLossRingFenced(!!existing.assessed_loss_ring_fenced);
        setOtherInterest(existing.other_interest ? String(existing.other_interest) : "");
        setClosingStock(existing.closing_stock != null ? String(existing.closing_stock) : "");
        setRaPrefilled(false);
        setPaidPrefilled(false);
      } else {
        const raFromExpenses = breakdown["Retirement Annuity"] ?? 0;
        setRaContributions(raFromExpenses > 0 ? String(raFromExpenses) : "");
        setRaPrefilled(raFromExpenses > 0);
        setTaxAlreadyPaid(payeFromIRP5 > 0 ? String(payeFromIRP5) : "");
        setPaidPrefilled(payeFromIRP5 > 0);
        nextLumpSumId.current = 1;
        setLumpSumEntries([emptyLumpSumEntry(0)]);
      }
    } catch (e) {
      console.error("TaxLiabilityInputs load error:", e);
    } finally {
      setLoading(false);
    }
  }, [user, activeTaxYear, loadIRP5, showLoss]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const handleCalculate = async () => {
    if (!user) return;

    const dobIso = dateOfBirth ? displayDateToISO(dateOfBirth) : "";
    const otherIncomeNorm = otherIncome.trim() || "0";
    const medMonthlyNorm = medicalAidMonthly.trim() || "0";
    const raNorm = raContributions.trim() || "0";
    const paidNorm = taxAlreadyPaid.trim() || "0";
    const priorLumpSumsNorm = priorLumpSums.trim() || "0";
    const assessedLossNorm = assessedLoss.trim() || "0";
    const closingStockNorm = closingStock.trim() || "0";
    const otherInterestNorm = otherInterest.trim() || "0";

    const normalisedLumpSumEntries = lumpSumEntries.map((entry) => ({
      ...entry,
      amountNorm: entry.amount.trim() || "0",
      actualTaxNorm: entry.actualTax.trim() || "0",
    }));

    const lumpSumErrors = normalisedLumpSumEntries.flatMap((entry, i) => {
      const label = i === 0 ? "Lump sum received this year" : `Lump sum ${i + 1} amount`;
      const errors = [validateNonNegativeAmount(entry.amountNorm, label)];
      if (entry.useActualTax) {
        errors.push(
          validateNonNegativeAmount(
            entry.actualTaxNorm,
            i === 0 ? "Actual tax from the directive" : `Lump sum ${i + 1} actual tax`,
          ),
        );
      }
      return errors;
    });

    const error = firstError(
      validateDateOfBirth(dobIso),
      validateNonNegativeAmount(otherIncomeNorm, "Other income"),
      validateNonNegativeAmount(medMonthlyNorm, "Medical aid monthly contribution"),
      validateNonNegativeAmount(raNorm, "Retirement annuity contributions"),
      validateNonNegativeAmount(paidNorm, "Tax already paid"),
      ...lumpSumErrors,
      validateNonNegativeAmount(priorLumpSumsNorm, "Earlier retirement or severance lump sums"),
      showLoss ? validateNonNegativeAmount(assessedLossNorm, "Loss from last year") : null,
      showStock ? validateNonNegativeAmount(closingStockNorm, "Stock you still had") : null,
      showLoss ? validateNonNegativeAmount(otherInterestNorm, "Interest earned in South Africa") : null,
      showLoss && parseFloat(otherInterestNorm) > parseFloat(otherIncomeNorm)
        ? "Interest earned in South Africa can't be more than your other income."
        : null,
    );
    if (error) {
      showNotice({ title: "Check your entries", message: error });
      return;
    }

    setSaving(true);
    try {
      const [expenseTotals, incomeTotals] = await Promise.all([
        expenseService.getTotals(user.id, activeTaxYear, vatRegistered),
        incomeService.getTotals(user.id, activeTaxYear),
        profileService.updateProfile(user.id, {
          date_of_birth: dobIso,
          medical_aid_monthly: parseFloat(medMonthlyNorm),
          medical_aid_dependants: medicalAidDependants,
        }),
      ]);
      // Phase 2 employees: travel claim off, IRP5 PAYE as the floor for tax
      // already paid. No change for anyone else (services/travelClaimService.ts).
      const savedRow = await taxLiabilityService.getEstimate(user.id, activeTaxYear);
      const adj = await employeeEstimateAdjustments(user.id, activeTaxYear, parseFloat(paidNorm), savedRow);
      // Phase 2 (F12): the stock change and salary. Zero without the flag.
      const closingValue = showStock ? parseFloat(closingStockNorm) : savedRow?.closing_stock ?? null;
      const p2 = await phase2Business(user.id, activeTaxYear, closingValue);
      const businessTaxableIncome = Math.max(
        0,
        incomeTotals.totalIncome - deductionsFor(expenseTotals, adj) - adj.travelClaim - adj.foreignExempt + p2.stockChange + (p2.assetRecoupments ?? 0),
      );

      const [primaryLumpSum, ...additionalLumpSumEntries] = normalisedLumpSumEntries;

      await taxLiabilityService.recalculateEstimate(user.id, activeTaxYear, {
        tax_year: activeTaxYear,
        other_taxable_income: parseFloat(otherIncomeNorm),
        retirement_annuity_contributions: parseFloat(raNorm),
        tax_already_paid: adj.taxAlreadyPaid,
        // Donations are saved on the Deductions screen (Phase 2); keep them.
        donations_ytd: savedRow?.donations_ytd ?? null,
        // Only Phase 2 builds send it; others keep whatever is saved.
        assessed_loss_brought_forward: showLoss
          ? (parseFloat(assessedLossNorm) > 0 ? parseFloat(assessedLossNorm) : null)
          : undefined,
        assessed_loss_ring_fenced: showLoss ? (parseFloat(assessedLossNorm) > 0 ? lossRingFenced : null) : undefined,
        closing_stock: showStock ? (closingStock.trim() ? parseFloat(closingStockNorm) : null) : undefined,
        other_interest: showLoss ? (parseFloat(otherInterestNorm) > 0 ? parseFloat(otherInterestNorm) : null) : undefined,
        remuneration: p2.remuneration,
        tradeProfit: Math.max(0, businessTaxableIncome - (p2.remuneration ?? 0) - (p2.otherSection ?? 0)),
        localInterest: phase2LocalInterest(p2, parseFloat(otherInterestNorm), parseFloat(otherIncomeNorm)),
        taxableCapitalGain: p2.taxableCapitalGain,
        exemptDividends: p2.exemptDividends,
        foreignTaxableIncome: p2.foreignTaxableIncome,
        foreignTaxPaid: p2.foreignTaxPaid,
        retirement_severance_lump_sum: parseFloat(primaryLumpSum.amountNorm),
        prior_retirement_severance_lump_sums: parseFloat(priorLumpSumsNorm),
        actual_lump_sum_tax: primaryLumpSum.useActualTax ? parseFloat(primaryLumpSum.actualTaxNorm) : null,
        additional_lump_sums: additionalLumpSumEntries
          .filter((entry) => parseFloat(entry.amountNorm) > 0)
          .map((entry) => ({
            grossAmount: parseFloat(entry.amountNorm),
            actualTax: entry.useActualTax ? parseFloat(entry.actualTaxNorm) : null,
          })),
        businessTaxableIncome,
        extraRetirementContributions: adj.retirementFromWork,
        dateOfBirth: dobIso,
        medicalAidDependants,
      });

      router.replace("/tax-liability-summary" as any);
    } catch {
      showNotice({ title: "Couldn't work out your tax", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  // Simple completion heuristic for the progress indicator — VAT registration
  // is read-only/informational here (see app/vat-summary.tsx) so it always
  // counts as done; every other section counts once its value is non-empty.
  const personalDone = !!dateOfBirth;
  const otherIncomeDone = otherIncome.trim() !== "";
  const medicalAidDone = medicalAidMonthly.trim() !== "";
  const retirementAnnuityDone = raContributions.trim() !== "";
  const lumpSumDone = lumpSumEntries.some((e) => e.amount.trim() !== "") || priorLumpSums.trim() !== "";
  const taxPaidDone = taxAlreadyPaid.trim() !== "";
  const lossDone = assessedLoss.trim() !== "";
  const showStock = showLoss && (stockLogged > 0 || openingStock > 0 || closingStock.trim() !== "");
  const stockDone = closingStock.trim() !== "";
  const sectionsDone = [personalDone, true, otherIncomeDone, medicalAidDone, retirementAnnuityDone, lumpSumDone, taxPaidDone, ...(showLoss ? [lossDone] : []), ...(showStock ? [stockDone] : [])]
    .filter(Boolean).length;
  const totalSections = 7 + (showLoss ? 1 : 0) + (showStock ? 1 : 0);

  // Expand whatever's still empty, collapse whatever's already filled — once,
  // right after the initial load finishes (see the accordion state comment
  // above for why this doesn't run on every render).
  useEffect(() => {
    if (loading || expansionInitialised.current) return;
    expansionInitialised.current = true;
    setExpanded({
      personal: !personalDone,
      otherIncome: !otherIncomeDone,
      medicalAid: !medicalAidDone,
      retirementAnnuity: !retirementAnnuityDone,
      lumpSum: !lumpSumDone,
      taxPaid: !taxPaidDone,
      loss: !lossDone,
      stock: !stockDone,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Tax refund or bill" subtitle={`For ${activeTaxYear}`} showBack />

      {!loading && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: space.md,
            paddingHorizontal: space.lg,
            paddingBottom: space.sm,
          }}
        >
          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colour.borderLight, overflow: "hidden" }}>
            <View
              style={{
                width: `${(sectionsDone / totalSections) * 100}%`,
                height: "100%",
                backgroundColor: colour.brandTeal,
                borderRadius: 3,
              }}
            />
          </View>
          <Text style={{ ...typography.progressLabel, color: colour.textSub }} numberOfLines={1}>
            {sectionsDone} of {totalSections} done
          </Text>
        </View>
      )}

      {loading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colour.primary} />
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <AccordionSection
              title="Personal details"
              summary={dateOfBirth ? `Born ${dateOfBirth}` : undefined}
              done={personalDone}
              stepNumber={1}
              expanded={!!expanded.personal}
              onToggle={() => toggleSection("personal")}
            >
              <MXInput
                label="Date of birth"
                value={dateOfBirth}
                onChangeText={(t) => setDateOfBirth(formatDateInputDDMMYYYY(t))}
                placeholder="DD/MM/YYYY"
                keyboardType="number-pad"
                hint="Older people pay less tax. This is also saved in My Profile."
              />
            </AccordionSection>

            <SectionCard title="VAT registration">
              <TouchableOpacity
                onPress={() => router.push("/vat-summary" as any)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingVertical: space.xs,
                }}
              >
                <View style={{ flex: 1, marginRight: space.md }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
                    {vatRegistered ? "VAT registered" : "Not VAT registered"}
                  </Text>
                  <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 2 }}>
                    As a registered vendor you claim VAT back separately via VAT201, so your business expenses are
                    deducted excluding VAT. This changes the refund or bill estimate below. Manage your
                    registration in the VAT area.
                  </Text>
                </View>
                <IconSymbol name="chevron.right" size={16} color={colour.textHint} />
              </TouchableOpacity>
            </SectionCard>

            <AccordionSection
              title="Other income"
              summary={`R ${otherIncome.trim() || "0"}`}
              done={otherIncomeDone}
              stepNumber={3}
              expanded={!!expanded.otherIncome}
              onToggle={() => toggleSection("otherIncome")}
            >
              <MXInput
                label="Other income"
                value={otherIncome}
                onChangeText={setOtherIncome}
                placeholder="0"
                keyboardType="decimal-pad"
                hint="Money you earned that is NOT already in this app, for example rental income, or money from another country. If you already added a salary using Add Income or Add IRP5 Income, do not add it again here."
              />
              {showLoss && otherIncome.trim() !== "" && parseFloat(otherIncome) > 0 && (
                <MXInput
                  label="Of this, interest earned in South Africa"
                  value={otherInterest}
                  onChangeText={setOtherInterest}
                  placeholder="0"
                  keyboardType="decimal-pad"
                  hint={`Interest from South African banks and investments. The first ${rand(INTEREST_EXEMPTION_UNDER_65)} a year is tax-free (${rand(INTEREST_EXEMPTION_FROM_65)} from age 65). Interest you added with Add Income is counted already.`}
                />
              )}
            </AccordionSection>

            <AccordionSection
              title="Medical aid"
              summary={medicalAidMonthly.trim() ? `R ${medicalAidMonthly}/month` : undefined}
              done={medicalAidDone}
              stepNumber={4}
              expanded={!!expanded.medicalAid}
              onToggle={() => toggleSection("medicalAid")}
            >
              <MXInput
                label="Monthly medical aid contribution"
                value={medicalAidMonthly}
                onChangeText={setMedicalAidMonthly}
                placeholder="0"
                keyboardType="decimal-pad"
                hint="How much you pay each month. Leave it at 0 if you don't belong to a medical aid. Doctor, dentist and pharmacy costs you pay yourself go in as Medical expenses, and we add them here for you."
              />
              <View>
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: colour.text, marginBottom: space.xs }}>
                  People on your medical aid (not counting you)
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <TouchableOpacity
                    onPress={() => setMedicalAidDependants((v) => Math.max(0, v - 1))}
                    style={{
                      width: 36, height: 36, borderRadius: 18,
                      backgroundColor: colour.surface2,
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 20, color: colour.text, lineHeight: 24 }}>−</Text>
                  </TouchableOpacity>
                  <Text style={{ fontSize: 20, fontWeight: "700", color: colour.text, minWidth: 28, textAlign: "center" }}>
                    {medicalAidDependants}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setMedicalAidDependants((v) => Math.min(10, v + 1))}
                    style={{
                      width: 36, height: 36, borderRadius: 18,
                      backgroundColor: colour.surface2,
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 20, color: colour.text, lineHeight: 24 }}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </AccordionSection>

            <AccordionSection
              title="Retirement annuity"
              summary={raContributions.trim() ? `R ${raContributions} this year` : undefined}
              done={retirementAnnuityDone}
              stepNumber={5}
              expanded={!!expanded.retirementAnnuity}
              onToggle={() => toggleSection("retirementAnnuity")}
            >
              <MXInput
                label="Retirement annuity contributions"
                value={raContributions}
                onChangeText={setRaContributions}
                placeholder="0"
                keyboardType="decimal-pad"
                hint={
                  raPrefilled
                    ? "We filled this in using your Retirement Annuity expenses. You can change it if it's wrong."
                    : "How much money you paid into your retirement annuity this year."
                }
              />
            </AccordionSection>

            <AccordionSection
              title="Retirement or severance lump sum"
              summary={lumpSumEntries[0]?.amount.trim() ? `R ${lumpSumEntries[0].amount}` : undefined}
              done={lumpSumDone}
              stepNumber={6}
              expanded={!!expanded.lumpSum}
              onToggle={() => toggleSection("lumpSum")}
            >
              <Text style={{ ...typography.hintText, color: colour.textSub }}>
                A once-off payout from retirement, retrenchment (severance), or death. Look for IRP5 source code
                3901 (retirement), 3907 or 3922 (severance), or 3915 (death benefit). SARS taxes this on its own
                separate table, with the first R550,000 (lifetime) tax-free, so keep it out of Other income above.
              </Text>

              {lumpSumEntries.map((entry, index) => (
                <View
                  key={entry.id}
                  style={{
                    gap: space.sm,
                    paddingTop: index === 0 ? 0 : space.md,
                    marginTop: index === 0 ? 0 : space.xs,
                    borderTopWidth: index === 0 ? 0 : 1,
                    borderTopColor: colour.borderLight,
                  }}
                >
                  {lumpSumEntries.length > 1 && (
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: colour.textSub }}>
                        Lump sum {index + 1}
                      </Text>
                      <TouchableOpacity onPress={() => removeLumpSumEntry(entry.id)}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: colour.danger }}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  <MXInput
                    label={index === 0 ? "Lump sum received this year" : "Amount"}
                    value={entry.amount}
                    onChangeText={(t) => updateLumpSumEntry(entry.id, { amount: t })}
                    placeholder="0"
                    keyboardType="decimal-pad"
                    hint="The GROSS amount before tax was taken off: the figure next to the source code on your IRP5, not the amount that actually landed in your bank account."
                  />
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: space.xs,
                    }}
                  >
                    <View style={{ flex: 1, marginRight: space.md }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
                        I know the actual tax from a SARS directive
                      </Text>
                      <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 2 }}>
                        Retirement/severance lump sums usually come with a SARS tax directive (form IRP3(a)): a
                        letter from SARS to your employer or fund saying exactly how much tax to deduct. If you have
                        one, switch this on and enter that exact amount instead of using our R550,000-table estimate.
                        The directive is more accurate because SARS can see things this app cannot, like every
                        lump sum you have ever received.
                      </Text>
                    </View>
                    <Switch
                      value={entry.useActualTax}
                      onValueChange={(v) => updateLumpSumEntry(entry.id, { useActualTax: v })}
                      trackColor={{ false: colour.border, true: colour.accent }}
                      thumbColor={colour.white}
                    />
                  </View>
                  {entry.useActualTax && (
                    <MXInput
                      label="Actual tax from the directive"
                      value={entry.actualTax}
                      onChangeText={(t) => updateLumpSumEntry(entry.id, { actualTax: t })}
                      placeholder="0"
                      keyboardType="decimal-pad"
                      hint="The exact 'tax on lump sum' figure shown on your SARS tax directive (IRP3(a)) or IRP5, not the amount you received after tax was already deducted."
                    />
                  )}
                </View>
              ))}

              <TouchableOpacity onPress={addLumpSumEntry} style={{ paddingVertical: space.xs }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.primary }}>
                  + Add another lump sum
                </Text>
              </TouchableOpacity>

              <MXInput
                label="Earlier lump sums (if any)"
                value={priorLumpSums}
                onChangeText={setPriorLumpSums}
                placeholder="0"
                keyboardType="decimal-pad"
                hint="Total of any retirement, retrenchment, or death benefit lump sums you received in previous years. The R550,000 tax-free amount is a lifetime total, not per payout, so this affects how much of it is left for this year's lump sum(s). Leave as 0 if this is your first."
              />
            </AccordionSection>

            <AccordionSection
              title="Tax already paid"
              summary={taxAlreadyPaid.trim() ? `R ${taxAlreadyPaid} paid` : undefined}
              done={taxPaidDone}
              stepNumber={7}
              expanded={!!expanded.taxPaid}
              onToggle={() => toggleSection("taxPaid")}
            >
              <MXInput
                label="Tax already paid"
                value={taxAlreadyPaid}
                onChangeText={setTaxAlreadyPaid}
                placeholder="0"
                keyboardType="decimal-pad"
                hint={
                  paidPrefilled
                    ? "We used the tax already taken from your salary. If you also paid SARS directly, add that too. You can change this number."
                    : "Tax already taken from your pay, or tax you paid to SARS yourself. This is not VAT. VAT is shown in VAT Summary."
                }
              />
            </AccordionSection>

            {showLoss && (
              <AccordionSection
                title="Loss from last year you can still use"
                summary={assessedLoss.trim() ? `R ${assessedLoss}` : undefined}
                done={lossDone}
                stepNumber={8}
                expanded={!!expanded.loss}
                onToggle={() => toggleSection("loss")}
              >
                <MXInput
                  label="Loss from last year you can still use"
                  value={assessedLoss}
                  onChangeText={setAssessedLoss}
                  placeholder="0"
                  keyboardType="decimal-pad"
                  hint="On your SARS assessment (ITA34) for last year, shown as the assessed loss carried forward. Leave it empty if there is none."
                />
                <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: space.sm }}>
                  This lowers the income you pay tax on in your Home estimate, tax summary and ITR12 pack. You don&apos;t type it into your ITR12: SARS takes it off from its own records.
                </Text>
                {assessedLoss.trim() !== "" && parseFloat(assessedLoss) > 0 && (
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: space.md }}>
                    <View style={{ flex: 1, marginRight: space.md }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
                        SARS ring-fenced this loss
                      </Text>
                      <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: 2 }}>
                        Your assessment says so if it did. Then the loss only comes off profit from the same business, not your salary or other income.
                      </Text>
                    </View>
                    <Switch
                      value={lossRingFenced}
                      onValueChange={setLossRingFenced}
                      trackColor={{ false: colour.border, true: colour.accent }}
                      thumbColor={colour.white}
                    />
                  </View>
                )}
              </AccordionSection>
            )}

            {showStock && (
              <AccordionSection
                title="Stock you still have"
                summary={closingStock.trim() ? `R ${closingStock}` : undefined}
                done={stockDone}
                stepNumber={showLoss ? 9 : 8}
                expanded={!!expanded.stock}
                onToggle={() => toggleSection("stock")}
              >
                <MXInput
                  label="Stock you still had on the last day of the tax year"
                  value={closingStock}
                  onChangeText={setClosingStock}
                  placeholder="0"
                  keyboardType="decimal-pad"
                  hint="What you paid for the stock and materials you had not sold or used by the end of February. Count it on that day. Leave it at 0 if you had none."
                />
                <Text style={{ ...typography.hintText, color: colour.textSub, marginTop: space.sm }}>
                  {openingStock > 0
                    ? `You had R ${openingStock.toLocaleString("en-ZA")} of stock at the start of this year (last year's figure). It is added to this year's cost, and what you still have is taken off.`
                    : "What you still have is taken off this year's cost. You claim it next year, when you sell or use it."}
                </Text>
              </AccordionSection>
            )}

            <MXButton
              label="Calculate my estimate"
              onPress={handleCalculate}
              loading={saving}
              fullWidth
              size="L"
            />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      <MXTabBar />
    </SafeAreaView>
  );
}
