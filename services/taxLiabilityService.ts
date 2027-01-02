import { isEnabled } from "@/lib/featureFlags";
import { annualMedicalContributions, classifyIncome, medicalTotals } from "@/lib/itr12Summary";
import { incomeExVat } from "@/lib/vat";
import { rentalCostsTotal } from "@/lib/rental";
import { investmentFigures } from "@/lib/investmentIncome";
import { capitalGainService } from "@/services/capitalGainService";
import { assetService } from "@/services/assetService";
import { supabase } from "@/lib/supabase";
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { deductionsFor, employeeEstimateAdjustments, type EmployeeAdjustments } from "@/services/travelClaimService";
import type { NewTaxLiabilityEstimate, TaxLiabilityEstimate } from "@/types/database";

export interface RecalculateEstimateInputs extends NewTaxLiabilityEstimate {
  businessTaxableIncome: number;
  /** Retirement contributions made through work (IRP5 4001, Phase 2
   *  employees). Counted in the calculation, never saved into
   *  retirement_annuity_contributions, which holds only what was typed in. */
  extraRetirementContributions?: number;
  dateOfBirth: string | null;
  medicalAidDependants: number;
  /** Phase 2 (F12): salary and other pay, for the retirement limit. */
  remuneration?: number;
  /** Phase 2 (F12): business profit without salary, for a ring-fenced loss. */
  tradeProfit?: number;
  /** Phase 2 extra: South African interest in income, for the exemption. */
  localInterest?: number;
  /** 40% of the year's net capital gain (things you sold). Calculation
   *  only, never saved. */
  taxableCapitalGain?: number;
  /** Dividends and overseas income (lib/investmentIncome.ts). Calculation
   *  only, never saved. */
  exemptDividends?: number;
  foreignTaxableIncome?: number;
  foreignTaxPaid?: number;
}

/** "2026/27" → "2025/26". */
export function priorTaxYear(taxYear: string): string {
  const start = parseInt(taxYear.split("/")[0], 10) - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

export interface Phase2Business {
  /** Stock on hand at the start of the year (last year's closing stock). */
  opening: number;
  /** Stock on hand on the last day of this year. */
  closing: number;
  /** closing - opening: added to business income (s22). */
  stockChange: number;
  /** Salary and other employment income for the year, without VAT. */
  remuneration?: number;
  /** Interest added as income this year ("Interest Received"). */
  interest?: number;
  /** Rent, interest, dividends and the like added as income: not business
   *  profit, so kept out of a ring-fenced loss. */
  otherSection?: number;
  /** Rental property costs (extra 2): already off income, and not trade. */
  rentalCosts?: number;
  /** Extra 4: things you own sold for more than was left to claim. Counts
   *  as business income. The allowances are in the expense totals. */
  assetRecoupments?: number;
  /** Things you sold: 40% of the year's net capital gain. */
  taxableCapitalGain?: number;
  /** Tax-free dividends (South African, and 25/45 of overseas ones). */
  exemptDividends?: number;
  /** Overseas income SA taxes. */
  foreignTaxableIncome?: number;
  /** Tax paid overseas that can count towards the credit. */
  foreignTaxPaid?: number;
}

const INTEREST_SOURCE = /Interest Received/i;

/** South African interest for the exemption: interest added as income plus
 *  the interest part of typed other income (never more than that figure).
 *  Undefined without phase2_breaks, so the live estimate is unchanged. */
export function phase2LocalInterest(
  p2: Phase2Business,
  otherInterest: number | null | undefined,
  otherTaxableIncome: number,
): number | undefined {
  if (p2.interest === undefined) return undefined;
  const typed = Math.min(Math.max(0, Number(otherInterest ?? 0)), Math.max(0, Number(otherTaxableIncome)));
  return p2.interest + typed;
}

/**
 * Phase 2 (F12) figures for the estimate: the stock change and salary for
 * the year. All zero, and remuneration left out, without phase2_breaks, so
 * the live estimate is unchanged. Pass closingStock to use a value that
 * isn't saved yet (the tax inputs screen); undefined reads the saved one.
 */
export async function phase2Business(
  userId: string,
  taxYear: string,
  closingStock: number | null | undefined,
): Promise<Phase2Business> {
  if (!isEnabled("phase2_breaks")) return { opening: 0, closing: 0, stockChange: 0 };
  const [prior, income, current, expenses, assets, gains] = await Promise.all([
    taxLiabilityService.getEstimate(userId, priorTaxYear(taxYear)).catch(() => null),
    incomeService.getIncome(userId, taxYear),
    closingStock === undefined ? taxLiabilityService.getEstimate(userId, taxYear).catch(() => null) : Promise.resolve(null),
    expenseService.getExpenses(userId, taxYear).catch(() => []),
    assetService.personalFigures(userId, taxYear).catch(() => null),
    capitalGainService.yearFigures(userId, taxYear).catch(() => null),
  ]);
  const opening = Math.max(0, Number(prior?.closing_stock ?? 0));
  const closing = Math.max(0, Number((closingStock === undefined ? current?.closing_stock : closingStock) ?? 0));
  const sum = (rows: typeof income) => rows.reduce((s, i) => s + incomeExVat(i), 0);
  const remuneration = sum(income.filter((i) => classifyIncome(i) === "employment"));
  const otherSection = sum(income.filter((i) => classifyIncome(i) === "otherSection"));
  const interest = sum(income.filter((i) => INTEREST_SOURCE.test(`${i.source ?? ""} ${i.category ?? ""}`)));
  const rentalCosts = rentalCostsTotal(expenses);
  const inv = investmentFigures(income);
  return {
    exemptDividends: inv.exemptDividends,
    foreignTaxableIncome: inv.foreignTaxable,
    foreignTaxPaid: inv.foreignTaxCountable,
    opening, closing, stockChange: closing - opening, remuneration, interest, otherSection, rentalCosts,
    assetRecoupments: assets?.recoupments ?? 0,
    taxableCapitalGain: gains?.taxableCapitalGain ?? 0,
  };
}

// Medical inputs for the calculator, from the profile's monthly medical aid
// amount and the Medical expenses logged for the year.
async function medicalInputs(userId: string, taxYear: string) {
  const [profile, expenses] = await Promise.all([
    profileService.getProfile(userId),
    expenseService.getExpenses(userId, taxYear),
  ]);
  const t = medicalTotals(expenses);
  return {
    medicalSchemeContributions: annualMedicalContributions(t, profile?.medical_aid_monthly),
    qualifyingMedicalExpenses: t.claimedNotPaid + t.notClaimed,
    hasDisability: profile?.has_disability ?? false,
  };
}

export const taxLiabilityService = {
  getEstimate: async (userId: string, taxYear: string): Promise<TaxLiabilityEstimate | null> => {
    const { data, error } = await supabase
      .from("tax_liability_estimates")
      .select("*")
      .eq("user_id", userId)
      .eq("tax_year", taxYear)
      // maybeSingle, not single: most users have no estimate row, and single()
      // turns that into an HTTP 406 on every Home/Reports load.
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data ?? null;
  },

  // Runs the pure lib/taxLiability.ts engine and upserts the raw inputs +
  // computed outputs together, so a tax year's estimate is self-contained.
  recalculateEstimate: async (
    userId: string,
    taxYear: string,
    inputs: RecalculateEstimateInputs,
  ): Promise<TaxLiabilityEstimate> => {
    const medical = await medicalInputs(userId, taxYear);
    const result = calculateTaxLiability({
      ...medical,
      taxYear,
      businessTaxableIncome: inputs.businessTaxableIncome,
      otherTaxableIncome: inputs.other_taxable_income,
      dateOfBirth: inputs.dateOfBirth,
      retirementAnnuityContributions: inputs.retirement_annuity_contributions + (inputs.extraRetirementContributions ?? 0),
      medicalAidDependants: inputs.medicalAidDependants,
      donationsYtd: inputs.donations_ytd ?? 0,
      assessedLossBroughtForward: inputs.assessed_loss_brought_forward ?? 0,
      assessedLossRingFenced: inputs.assessed_loss_ring_fenced ?? false,
      tradeProfit: inputs.tradeProfit,
      remuneration: inputs.remuneration,
      localInterest: inputs.localInterest,
      taxableCapitalGain: inputs.taxableCapitalGain,
      exemptDividends: inputs.exemptDividends,
      foreignTaxableIncome: inputs.foreignTaxableIncome,
      foreignTaxPaid: inputs.foreignTaxPaid,
      taxAlreadyPaid: inputs.tax_already_paid,
      retirementSeveranceLumpSum: inputs.retirement_severance_lump_sum,
      priorRetirementSeveranceLumpSums: inputs.prior_retirement_severance_lump_sums,
      actualLumpSumTax: inputs.actual_lump_sum_tax ?? undefined,
      additionalLumpSums: inputs.additional_lump_sums?.map((entry) => ({
        grossAmount: entry.grossAmount,
        actualTax: entry.actualTax ?? undefined,
      })),
    });

    const row = {
      user_id: userId,
      tax_year: taxYear,
      other_taxable_income: inputs.other_taxable_income,
      retirement_annuity_contributions: inputs.retirement_annuity_contributions,
      tax_already_paid: inputs.tax_already_paid,
      donations_ytd: inputs.donations_ytd ?? null,
      // Sent only when given (Phase 2 tax inputs), so live saves are unchanged
      // and an upsert without it keeps the saved value.
      ...(inputs.assessed_loss_brought_forward !== undefined && {
        assessed_loss_brought_forward: inputs.assessed_loss_brought_forward,
      }),
      ...(inputs.assessed_loss_ring_fenced !== undefined && {
        assessed_loss_ring_fenced: inputs.assessed_loss_ring_fenced,
      }),
      ...(inputs.closing_stock !== undefined && { closing_stock: inputs.closing_stock }),
      ...(inputs.other_interest !== undefined && { other_interest: inputs.other_interest }),
      retirement_severance_lump_sum: inputs.retirement_severance_lump_sum,
      prior_retirement_severance_lump_sums: inputs.prior_retirement_severance_lump_sums,
      actual_lump_sum_tax: inputs.actual_lump_sum_tax ?? null,
      additional_lump_sums: inputs.additional_lump_sums ?? [],
      taxable_income: result.taxableIncome,
      gross_tax: result.grossTax,
      rebates_applied: result.rebatesApplied,
      medical_credit_applied: result.medicalCreditApplied,
      lump_sum_tax: result.lumpSumTax,
      final_liability: result.finalLiability,
      last_calculated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from("tax_liability_estimates")
      .upsert(row, { onConflict: "user_id,tax_year" })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data;
  },

  // Re-run an existing estimate against the CURRENT income and deductions
  // (every expense row, incl. mileage-derived ones like wear & tear), keeping
  // the user's saved inputs. Returns null if they haven't set one up yet.
  // Used wherever the stored figure is shown (Home, the summary screen) and
  // after anything that changes deductions behind the scenes, so the Home
  // "refund or bill" figure never lags behind the expenses it's built from.
  refreshEstimate: async (
    userId: string,
    taxYear: string,
  ): Promise<{
    estimate: TaxLiabilityEstimate;
    input: TaxLiabilityInput;
    travelClaim: number;
    foreignExempt: number;
    adjustments: EmployeeAdjustments;
    /** The expenses taken off income in this estimate (deductionsFor). */
    deductions: number;
  } | null> => {
    const existing = await taxLiabilityService.getEstimate(userId, taxYear);
    if (!existing) return null;

    const profile = await profileService.getProfile(userId);
    const [expenseTotals, incomeTotals] = await Promise.all([
      expenseService.getTotals(userId, taxYear, profile?.vat_registered ?? false),
      incomeService.getTotals(userId, taxYear),
    ]);
    // Phase 2 employees: the travel claim comes off, and PAYE on their IRP5s
    // counts as tax already paid. Zero / unchanged for everyone else.
    const adj = await employeeEstimateAdjustments(userId, taxYear, existing.tax_already_paid, existing);
    const deductions = deductionsFor(expenseTotals, adj);
    // Phase 2 (F12): stock on hand changes Cost of Sales. 0 for everyone else.
    const p2 = await phase2Business(userId, taxYear, existing.closing_stock ?? null);
    const businessTaxableIncome = Math.max(
      0,
      incomeTotals.totalIncome - deductions - adj.travelClaim - adj.foreignExempt + p2.stockChange + (p2.assetRecoupments ?? 0),
    );
    // Trade profit leaves out salary and other-section income; rental costs
    // were taken off with the other deductions, so they are added back here.
    const tradeProfit = Math.max(0, businessTaxableIncome - (p2.remuneration ?? 0) - (p2.otherSection ?? 0) + (p2.rentalCosts ?? 0));
    const localInterest = phase2LocalInterest(p2, existing.other_interest, existing.other_taxable_income);
    const taxAlreadyPaid = adj.taxAlreadyPaid;

    const input: TaxLiabilityInput = {
      ...(await medicalInputs(userId, taxYear)),
      taxYear,
      businessTaxableIncome,
      otherTaxableIncome: existing.other_taxable_income,
      dateOfBirth: profile?.date_of_birth ?? null,
      retirementAnnuityContributions: existing.retirement_annuity_contributions + adj.retirementFromWork,
      medicalAidDependants: profile?.medical_aid_dependants ?? 0,
      donationsYtd: existing.donations_ytd ?? 0,
      assessedLossBroughtForward: existing.assessed_loss_brought_forward ?? 0,
      assessedLossRingFenced: existing.assessed_loss_ring_fenced ?? false,
      tradeProfit,
      remuneration: p2.remuneration,
      localInterest,
      taxableCapitalGain: p2.taxableCapitalGain,
      exemptDividends: p2.exemptDividends,
      foreignTaxableIncome: p2.foreignTaxableIncome,
      foreignTaxPaid: p2.foreignTaxPaid,
      taxAlreadyPaid,
      retirementSeveranceLumpSum: existing.retirement_severance_lump_sum,
      priorRetirementSeveranceLumpSums: existing.prior_retirement_severance_lump_sums,
      actualLumpSumTax: existing.actual_lump_sum_tax ?? undefined,
      additionalLumpSums: existing.additional_lump_sums?.map((entry) => ({
        grossAmount: entry.grossAmount,
        actualTax: entry.actualTax ?? undefined,
      })),
    };

    // Passes EVERY saved input back through. The summary screen's old inline
    // version dropped actual_lump_sum_tax / additional_lump_sums, which wiped
    // them on every view.
    const estimate = await taxLiabilityService.recalculateEstimate(userId, taxYear, {
      tax_year: taxYear,
      other_taxable_income: existing.other_taxable_income,
      retirement_annuity_contributions: existing.retirement_annuity_contributions,
      tax_already_paid: taxAlreadyPaid,
      donations_ytd: existing.donations_ytd,
      assessed_loss_brought_forward: existing.assessed_loss_brought_forward ?? undefined,
      assessed_loss_ring_fenced: existing.assessed_loss_ring_fenced ?? undefined,
      closing_stock: existing.closing_stock ?? undefined,
      other_interest: existing.other_interest ?? undefined,
      tradeProfit,
      remuneration: p2.remuneration,
      localInterest,
      taxableCapitalGain: p2.taxableCapitalGain,
      exemptDividends: p2.exemptDividends,
      foreignTaxableIncome: p2.foreignTaxableIncome,
      foreignTaxPaid: p2.foreignTaxPaid,
      retirement_severance_lump_sum: existing.retirement_severance_lump_sum,
      prior_retirement_severance_lump_sums: existing.prior_retirement_severance_lump_sums,
      actual_lump_sum_tax: existing.actual_lump_sum_tax,
      additional_lump_sums: existing.additional_lump_sums,
      businessTaxableIncome,
      extraRetirementContributions: adj.retirementFromWork,
      dateOfBirth: profile?.date_of_birth ?? null,
      medicalAidDependants: profile?.medical_aid_dependants ?? 0,
    });
    return { estimate, input, travelClaim: adj.travelClaim, foreignExempt: adj.foreignExempt, adjustments: adj, deductions };
  },

  // Phase 2 (B7): donations and the working-abroad answers are saved straight
  // to the year's estimate row (created if there is none yet), then the
  // estimate is worked out again so Home shows the new figure.
  saveDeductionInputs: async (
    userId: string,
    taxYear: string,
    patch: Partial<Pick<TaxLiabilityEstimate, "donations_ytd" | "days_abroad" | "longest_stretch_abroad" | "foreign_employment_income">>,
  ): Promise<void> => {
    const { error } = await supabase
      .from("tax_liability_estimates")
      .upsert({ user_id: userId, tax_year: taxYear, ...patch }, { onConflict: "user_id,tax_year" });
    if (error) throw new Error(error.message);
    await taxLiabilityService.refreshEstimate(userId, taxYear);
  },

  getOrCreate: async (
    userId: string,
    taxYear: string,
    fallbackInputs: RecalculateEstimateInputs,
  ): Promise<TaxLiabilityEstimate> => {
    const existing = await taxLiabilityService.getEstimate(userId, taxYear);
    if (existing) return existing;
    return taxLiabilityService.recalculateEstimate(userId, taxYear, fallbackInputs);
  },
};
