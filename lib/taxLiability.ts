// SARS tax liability estimation — pure calculation, no I/O.
// Implements the ITR12 "step 2" formula: taxable income → SARS brackets →
// less rebates & medical credits → less tax already paid = owed or refund.
// See TaxLiabilityInput/Result below for the exact shape; keep this file
// free of Supabase/React so it stays independently testable
// (see __tests__/lib/taxLiability.test.ts).

import {
  computeGrossTax,
  medicalTaxCreditForYear,
  raDeductionCap,
  retirementSeveranceLumpSumTax,
  taxDataForYear,
  DONATIONS_DEDUCTION_SHARE,
  interestExemption,
} from "@/lib/taxRules";
import { foreignTaxCredit } from "@/lib/investmentIncome";

export interface TaxLiabilityInput {
  taxYear: string;
  /** Turnover minus allowable business expenses — computed by the caller. */
  businessTaxableIncome: number;
  /** Single combined figure for income outside the business (salary, rental, investments, etc). */
  otherTaxableIncome: number;
  /** "YYYY-MM-DD"; null if not yet captured — treated as under-65 (primary rebate only). */
  dateOfBirth: string | null;
  /** Raw contributions before the S11F cap is applied. */
  retirementAnnuityContributions: number;
  /** Dependants on the medical aid, excluding the main member. */
  medicalAidDependants: number;
  /**
   * Medical aid contributions paid for the year (code 4005). The monthly
   * medical scheme fees credit only applies when this is above 0, i.e. the
   * person actually belongs to a medical aid. Omitted = 0 = no medical aid.
   */
  medicalSchemeContributions?: number;
  /** Qualifying medical costs the medical aid didn't pay (codes 4020 + 4034). */
  qualifyingMedicalExpenses?: number;
  /** The person, their spouse or a child has a disability (s6B 7.5% limit doesn't apply). */
  hasDisability?: boolean;
  /**
   * Section 18A donations for the tax year. Deductible up to 10% of taxable
   * income before donations (lib/taxRules.ts DONATIONS_DEDUCTION_SHARE).
   */
  donationsYtd: number;
  /**
   * Phase 2 (F12): the assessed loss carried forward on last year's SARS
   * assessment (ITA34). Set off against this year's income before the
   * retirement and donations limits are worked out, as SARS sets off a
   * balance of assessed loss (s20) in working out taxable income. Omitted
   * or 0 for everyone without one, which changes nothing.
   */
  assessedLossBroughtForward?: number;
  /**
   * SARS ring-fenced the loss (s20A, on the ITA34): it can only come off
   * profit from the same business (tradeProfit), not salary or other income.
   */
  assessedLossRingFenced?: boolean;
  /** Profit from the business alone (no salary), for a ring-fenced loss.
   *  Omitted = businessTaxableIncome. */
  tradeProfit?: number;
  /**
   * Phase 2: salary and other pay (remuneration). The retirement limit is
   * 27.5% of the higher of remuneration and taxable income (s11F), and a
   * loss from last year doesn't lower remuneration. Omitted = 0, which
   * leaves the limit on taxable income as before.
   */
  remuneration?: number;
  /**
   * Phase 2: interest earned in South Africa that is inside business or
   * other income. Up to the yearly amount is tax-free (s10(1)(i)) and comes
   * off first. Omitted = 0, which changes nothing.
   */
  localInterest?: number;
  /** 40% of the net capital gain (lib/capitalGains.ts). Counts towards
   *  taxable income and the donations limit, not the retirement cap. */
  taxableCapitalGain?: number;
  /** Dividends inside business or other income that are tax-free: South
   *  African dividends and 25/45 of overseas ones (lib/investmentIncome.ts).
   *  Come off income like tax-free interest. Omitted = 0. */
  exemptDividends?: number;
  /** Overseas income SA taxes, for the limit on the overseas tax credit. */
  foreignTaxableIncome?: number;
  /** Tax paid overseas that can count (s6quat). Omitted = 0. */
  foreignTaxPaid?: number;
  /** PAYE withheld or provisional tax paid to date for this tax year — include
   * any tax already withheld on the lump sum below (e.g. via a SARS tax
   * directive), since taxAlreadyPaid is one combined "total tax paid" figure. */
  taxAlreadyPaid: number;
  /**
   * A retirement, death, or severance/retrenchment lump sum received this
   * tax year (e.g. IRP5 source code 3901/3907/etc, or a tax directive).
   * Taxed on its OWN separate SARS table (retirementSeveranceLumpSumTax) —
   * never added to otherTaxableIncome, which would tax it at normal
   * marginal rates and significantly overstate the liability.
   */
  retirementSeveranceLumpSum: number;
  /**
   * Rand total of qualifying retirement/severance lump sums already
   * received in PRIOR tax years (since 1 Oct 2007), needed because the
   * R550,000 tax-free amount is a lifetime total, not per payout. 0 if this
   * is the person's first such lump sum.
   */
  priorRetirementSeveranceLumpSums: number;
  /**
   * The real, authoritative tax SARS charged on retirementSeveranceLumpSum,
   * from an already-issued tax directive, if known. retirementSeveranceLumpSumTax
   * (see lib/taxRules.ts) is only an ESTIMATE using the standard table — a
   * real directive can differ because SARS's own calculation accounts for
   * factors this app cannot see (e.g. the person's full lifetime lump sum
   * history). When provided, this is used directly instead of the estimate.
   */
  actualLumpSumTax?: number;
  /**
   * Additional retirement/death/severance lump sums received in the SAME
   * tax year beyond the primary one above — e.g. a severance payout plus a
   * separately-directived share scheme vesting lump sum. Each is summed
   * into the total lump sum gross amount and tax alongside the primary
   * entry (see LumpSumEntry and TaxLiabilityResult.lumpSumEntries).
   */
  additionalLumpSums?: LumpSumEntry[];
}

/** One retirement/severance lump sum payout: its gross amount, and — if
 * already known from an issued SARS directive — the real tax charged on it. */
export interface LumpSumEntry {
  grossAmount: number;
  actualTax?: number;
}

export interface TaxLiabilityResult {
  taxYear: string;
  retirementAnnuityDeductible: number;
  retirementAnnuityCap: number;
  /** Tax-free part of South African interest (0 when none). */
  interestExempt: number;
  /** Tax-free dividends taken off income (0 when none). */
  dividendsExempt: number;
  /** Tax paid overseas taken off the tax (0 when none). */
  foreignTaxCredit: number;
  taxableCapitalGain: number;
  /** Part of last year's loss used this year (0 when none). */
  assessedLossUsed: number;
  /** Part of last year's loss still to use after this year. */
  assessedLossLeft: number;
  /** Section 18A donations allowed this year (capped at 10%). */
  donationsDeductible: number;
  taxableIncome: number;
  grossTax: number;
  /** Age as at the end of the tax year (28/29 Feb); null if date of birth unknown. */
  age: number | null;
  primaryRebate: number;
  secondaryRebate: number;
  tertiaryRebate: number;
  rebatesApplied: number;
  taxAfterRebates: number;
  /** Medical scheme fees credit (s6A) + additional medical expenses credit (s6B). */
  medicalCreditApplied: number;
  /** s6A part of medicalCreditApplied. */
  medicalSchemeFeesCredit: number;
  /** s6B part of medicalCreditApplied. */
  additionalMedicalCredit: number;
  taxAfterCredits: number;
  taxAlreadyPaid: number;
  /** Sum of every lump sum entry's gross amount (primary + additionalLumpSums). */
  retirementSeveranceLumpSum: number;
  /** Sum of every lump sum entry's tax (primary + additionalLumpSums combined) — not part of grossTax/taxAfterCredits above. */
  lumpSumTax: number;
  /** Per-entry breakdown behind retirementSeveranceLumpSum/lumpSumTax above, in the order given (primary first). Excludes zero-amount entries. */
  lumpSumEntries: { grossAmount: number; tax: number; isActual: boolean }[];
  /** Positive = amount owing to SARS. Negative = refund due. Not floored at 0. */
  finalLiability: number;
}

// Builds the per-entry lump sum breakdown (primary + additionalLumpSums) and
// their gross/tax totals. Each entry without an actualTax override is taxed
// against the standard table cumulatively — the R550,000 lifetime exemption
// is consumed in order, starting from priorRetirementSeveranceLumpSums and
// growing by each entry's gross amount as we go, whether that entry's own
// tax came from an actual directive or an estimate (SARS's lifetime
// aggregation is based on amounts received, not on how the tax was sourced).
function computeLumpSumBreakdown(
  input: TaxLiabilityInput,
): { totalGross: number; totalTax: number; entries: { grossAmount: number; tax: number; isActual: boolean }[] } {
  const rawEntries: LumpSumEntry[] = [
    { grossAmount: input.retirementSeveranceLumpSum, actualTax: input.actualLumpSumTax },
    ...(input.additionalLumpSums ?? []),
  ].filter((entry) => Math.max(0, entry.grossAmount) > 0);

  let runningPrior = Math.max(0, input.priorRetirementSeveranceLumpSums);
  let totalGross = 0;
  let totalTax = 0;
  const entries = rawEntries.map((entry) => {
    const grossAmount = Math.max(0, entry.grossAmount);
    const isActual = entry.actualTax !== undefined && entry.actualTax !== null;
    const tax = isActual
      ? Math.max(0, entry.actualTax as number)
      : retirementSeveranceLumpSumTax(grossAmount, runningPrior);
    totalGross += grossAmount;
    totalTax += tax;
    runningPrior += grossAmount;
    return { grossAmount, tax, isActual };
  });

  return { totalGross, totalTax, entries };
}

// Age as at the end of the given tax year (28/29 February). Uses
// `new Date(endCalendarYear, 2, 0)` — day 0 of March — which resolves to the
// last day of February and is leap-year-safe for any calendar year, not just
// the years currently hardcoded in TAX_DATA_BY_YEAR.
/**
 * s6B additional medical expenses tax credit (SARS ITR12 comprehensive guide,
 * medical sections 9.1.4 to 9.1.6):
 * - 65 or older, or a disability in the family: 33.3% of (contributions above
 *   3 x the s6A credit + qualifying medical expenses).
 * - Under 65 with no disability: 25% of the amount by which (contributions
 *   above 4 x the s6A credit + qualifying medical expenses) exceeds 7.5% of
 *   taxable income.
 */
export function additionalMedicalExpensesCredit(p: {
  contributions: number;
  schemeFeesCredit: number;
  qualifyingExpenses: number;
  taxableIncome: number;
  olderOrDisabled: boolean;
}): number {
  if (p.olderOrDisabled) {
    const excess = Math.max(0, p.contributions - 3 * p.schemeFeesCredit);
    return Math.round((excess + p.qualifyingExpenses) * 0.333);
  }
  const excess = Math.max(0, p.contributions - 4 * p.schemeFeesCredit);
  const aboveThreshold = excess + p.qualifyingExpenses - 0.075 * p.taxableIncome;
  return Math.max(0, Math.round(aboveThreshold * 0.25));
}

export function ageAtTaxYearEnd(dateOfBirth: string | null, taxYear: string): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (isNaN(dob.getTime())) return null;

  const startYear = parseInt(taxYear.split("/")[0], 10);
  if (isNaN(startYear)) return null;
  const endCalendarYear = startYear + 1;
  const taxYearEnd = new Date(endCalendarYear, 2, 0); // last day of February, endCalendarYear

  let age = taxYearEnd.getFullYear() - dob.getFullYear();
  const hadBirthdayYet =
    taxYearEnd.getMonth() > dob.getMonth() ||
    (taxYearEnd.getMonth() === dob.getMonth() && taxYearEnd.getDate() >= dob.getDate());
  if (!hadBirthdayYet) age--;
  return age;
}


export function calculateTaxLiability(input: TaxLiabilityInput): TaxLiabilityResult {
  const yearData = taxDataForYear(input.taxYear);

  // S11F cap: 27.5% of the greater of remuneration or taxable income. v1 has
  // no separate "remuneration" input — freelancers' combined business + other
  // income stands in for it, which collapses to the same figure here.
  // Last year's loss (F12) comes off income first. 0 for everyone else.
  const lossBroughtForward = Math.max(0, input.assessedLossBroughtForward ?? 0);
  // Tax-free interest isn't taxable income, so it comes off first. 0 for
  // everyone without interest.
  const interestExempt = interestExemption(input.localInterest ?? 0, ageAtTaxYearEnd(input.dateOfBirth, input.taxYear));
  const dividendsExempt = Math.min(
    Math.max(0, input.exemptDividends ?? 0),
    Math.max(0, input.businessTaxableIncome + input.otherTaxableIncome - interestExempt),
  );
  const incomeBeforeLoss = input.businessTaxableIncome + input.otherTaxableIncome - interestExempt - dividendsExempt;
  // A ring-fenced loss only comes off the business's own profit (s20A).
  // A taxable capital gain is taxable income too, so a loss can come off it.
  const taxableCapitalGain = Math.max(0, input.taxableCapitalGain ?? 0);
  const lossCanCome = input.assessedLossRingFenced
    ? Math.min(Math.max(0, input.tradeProfit ?? input.businessTaxableIncome), Math.max(0, incomeBeforeLoss))
    : Math.max(0, incomeBeforeLoss + taxableCapitalGain);
  const assessedLossUsed = Math.min(lossBroughtForward, lossCanCome);
  const assessedLossLeft = lossBroughtForward - assessedLossUsed;
  // s11F: the higher of remuneration and taxable income before the
  // retirement deduction (after last year's loss), leaving out the taxable
  // capital gain.
  const incomeWithoutGain = incomeBeforeLoss - assessedLossUsed;
  const income = incomeWithoutGain + taxableCapitalGain;
  const incomeForRaCap = Math.max(Math.max(0, input.remuneration ?? 0), incomeWithoutGain);
  const retirementAnnuityCap = raDeductionCap(incomeForRaCap, input.taxYear);
  const retirementAnnuityDeductible = Math.min(
    Math.max(input.retirementAnnuityContributions, 0),
    retirementAnnuityCap,
  );

  // Section 18A: up to 10% of taxable income before donations (after
  // retirement contributions). Only Phase 2 screens save donations, so for
  // everyone else donationsYtd is 0 and this stays 0.
  const beforeDonations = Math.max(
    0,
    income - retirementAnnuityDeductible,
  );
  const donationsDeductible = Math.min(
    Math.max(input.donationsYtd ?? 0, 0),
    Math.round(beforeDonations * DONATIONS_DEDUCTION_SHARE * 100) / 100,
  );

  const taxableIncome = Math.max(
    0,
    income - retirementAnnuityDeductible - donationsDeductible,
  );

  const grossTax = computeGrossTax(taxableIncome, yearData.brackets);

  const age = ageAtTaxYearEnd(input.dateOfBirth, input.taxYear);
  const primaryRebate = yearData.rebates.primary;
  const secondaryRebate = age !== null && age >= 65 ? yearData.rebates.secondary : 0;
  const tertiaryRebate = age !== null && age >= 75 ? yearData.rebates.tertiary : 0;
  const rebatesApplied = primaryRebate + secondaryRebate + tertiaryRebate;

  const taxAfterRebates = Math.max(0, grossTax - rebatesApplied);

  // s6A: a fixed monthly credit, but only for someone who pays a medical aid.
  // It used to be applied to everyone, which overstated refunds for people
  // with no medical aid.
  const contributions = Math.max(0, input.medicalSchemeContributions ?? 0);
  const medicalSchemeFeesCredit = contributions > 0 ? medicalTaxCreditForYear(input.medicalAidDependants, input.taxYear) : 0;
  const additionalMedicalCredit = additionalMedicalExpensesCredit({
    contributions,
    schemeFeesCredit: medicalSchemeFeesCredit,
    qualifyingExpenses: Math.max(0, input.qualifyingMedicalExpenses ?? 0),
    taxableIncome,
    olderOrDisabled: (age !== null && age >= 65) || !!input.hasDisability,
  });
  const medicalCreditApplied = medicalSchemeFeesCredit + additionalMedicalCredit;
  // Tax paid overseas (s6quat), capped at the SA tax on that income.
  const foreignCredit = foreignTaxCredit({
    countable: input.foreignTaxPaid ?? 0,
    foreignTaxable: Math.max(0, input.foreignTaxableIncome ?? 0),
    taxableIncome,
    normalTax: taxAfterRebates,
  });
  const taxAfterCredits = Math.max(0, taxAfterRebates - medicalCreditApplied - foreignCredit);

  const { totalGross: lumpSumGrossTotal, totalTax: lumpSumTax, entries: lumpSumEntries } =
    computeLumpSumBreakdown(input);

  const finalLiability = taxAfterCredits + lumpSumTax - input.taxAlreadyPaid;

  return {
    taxYear: input.taxYear,
    retirementAnnuityDeductible,
    interestExempt,
    dividendsExempt,
    foreignTaxCredit: foreignCredit,
    taxableCapitalGain,
    assessedLossUsed,
    assessedLossLeft,
    retirementAnnuityCap,
    donationsDeductible,
    taxableIncome,
    grossTax,
    age,
    primaryRebate,
    secondaryRebate,
    tertiaryRebate,
    rebatesApplied,
    taxAfterRebates,
    medicalCreditApplied,
    medicalSchemeFeesCredit,
    additionalMedicalCredit,
    taxAfterCredits,
    taxAlreadyPaid: input.taxAlreadyPaid,
    retirementSeveranceLumpSum: lumpSumGrossTotal,
    lumpSumTax,
    lumpSumEntries,
    finalLiability,
  };
}
