// SARS tax rules — update here each tax year, changes apply everywhere.

// Derive the SA tax year string (e.g. "2026/27") from any ISO date string.
// SA tax year runs 1 March → last day of February the following year.
export function taxYearForDate(dateStr: string): string {
  const d = new Date(dateStr);
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1-indexed
  const startYear = month >= 3 ? year : year - 1;
  return `${startYear}/${String(startYear + 1).slice(-2)}`;
}

// The tax year in effect right now. Computed from the device clock (not a
// hardcoded string) so it rolls over automatically on 1 March every year —
// a hardcoded ACTIVE_TAX_YEAR previously went stale and mis-tagged every
// record created while it lagged (see 20260630000001_fix_expense_tax_years.sql).
export function getCurrentTaxYear(now: Date = new Date()): string {
  return taxYearForDate(now.toISOString());
}

export const TAX_YEAR = getCurrentTaxYear();

export interface TaxBracket { limit: number; rate: number; base: number }
export interface RebateSchedule { primary: number; secondary: number; tertiary: number }
export interface MedicalCreditRates {
  taxpayerOrSoleDependant: number;  // monthly — taxpayer alone, or taxpayer + first dependant if no other member
  taxpayerPlusOneDependant: number; // monthly — combined rate for taxpayer + one dependant
  additionalDependant: number;      // monthly — each dependant beyond the first
}
export interface YearTaxData {
  brackets: TaxBracket[];
  rebates: RebateSchedule;
  thresholds: { under65: number; from65: number; from75: number };
  medicalCredit: MedicalCreditRates;
  raDeductionAnnualCap: number; // absolute S11F cap, Rand
  /** Employee travel allowance, actual costs: the most of a vehicle's cost
   *  wear and tear may be worked out on (s8(1)(b)(iiiA)(bb)). It is the top
   *  value band of that year's SARS Fixed Cost Table in the SARS logbook. */
  travelVehicleCostCap: number;
}

// Full SARS constants by tax year — brackets, rebates, thresholds, medical
// scheme fees tax credit rates, and the S11F retirement annuity deduction
// cap. Unlike TAX_YEAR above, none of this can be derived from the date —
// SARS publishes new figures each year (usually around the February Budget
// Speech) and this table must be updated by hand once they do, or estimates
// for the new tax year will silently use the prior year's figures.
// Source: sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals and
// sars.gov.za/tax-rates/medical-tax-credit-rates — verified 2 Aug 2026.
// Re-verify against the live SARS pages and add the new year by hand after
// each Budget Speech before relying on it in-app — do not carry figures
// forward from memory once a new Speech has been delivered.
export const TAX_DATA_BY_YEAR: Record<string, YearTaxData> = {
  "2026/27": {
    brackets: [
      { limit: 245100,   rate: 0.18, base: 0      },
      { limit: 383100,   rate: 0.26, base: 44118  },
      { limit: 530200,   rate: 0.31, base: 79998  },
      { limit: 695800,   rate: 0.36, base: 125599 },
      { limit: 887000,   rate: 0.39, base: 185215 },
      { limit: 1878600,  rate: 0.41, base: 259783 },
      { limit: Infinity, rate: 0.45, base: 666339 },
    ],
    rebates: { primary: 17820, secondary: 9765, tertiary: 3249 },
    thresholds: { under65: 99000, from65: 153250, from75: 171300 },
    medicalCredit: { taxpayerOrSoleDependant: 376, taxpayerPlusOneDependant: 752, additionalDependant: 254 },
    raDeductionAnnualCap: 430000,
    // SARS eLogbook 2026/27: top band "exceeding 920 000" (verified 10 Dec 2026).
    travelVehicleCostCap: 920000,
  },
  "2025/26": {
    brackets: [
      { limit: 237100,   rate: 0.18, base: 0      },
      { limit: 370500,   rate: 0.26, base: 42678  },
      { limit: 512800,   rate: 0.31, base: 77362  },
      { limit: 673000,   rate: 0.36, base: 121475 },
      { limit: 857900,   rate: 0.39, base: 179147 },
      { limit: 1817000,  rate: 0.41, base: 251258 },
      { limit: Infinity, rate: 0.45, base: 644489 },
    ],
    rebates: { primary: 17235, secondary: 9444, tertiary: 3145 },
    thresholds: { under65: 95750, from65: 148217, from75: 165689 },
    medicalCredit: { taxpayerOrSoleDependant: 364, taxpayerPlusOneDependant: 728, additionalDependant: 246 },
    raDeductionAnnualCap: 350000,
    // SARS eLogbook 2025/26: top band "exceeding 800 000" (verified 10 Dec 2026).
    travelVehicleCostCap: 800000,
  },
};

function latestKnownTaxYear(): string {
  return Object.keys(TAX_DATA_BY_YEAR).sort().reverse()[0];
}

// Look up a year's full constants, falling back to the newest known year if
// the requested year hasn't been added to the table yet (SARS brackets only
// ever move in the taxpayer's favour year over year, so this is the
// least-wrong guess).
export function taxDataForYear(taxYear: string): YearTaxData {
  return TAX_DATA_BY_YEAR[taxYear] ?? TAX_DATA_BY_YEAR[latestKnownTaxYear()];
}

// Kept for backward compatibility — every existing caller of TAX_BRACKETS
// wants "the current year's brackets" and none pass a tax year explicitly.
// Physically derived from TAX_DATA_BY_YEAR so there is exactly one copy of
// each year's figures, not two that can drift apart.
export const TAX_BRACKETS = taxDataForYear(TAX_YEAR).brackets;

export function getMarginalRate(income: number): number {
  for (const bracket of TAX_BRACKETS) {
    if (income <= bracket.limit) return bracket.rate;
  }
  return 0.45;
}

// Per-year marginal rate — use this (not getMarginalRate) for any
// calculation that must respect a specific, possibly-non-current tax year,
// e.g. the tax liability engine in lib/taxLiability.ts.
export function getMarginalRateForYear(income: number, taxYear: string): number {
  const { brackets } = taxDataForYear(taxYear);
  for (const bracket of brackets) {
    if (income <= bracket.limit) return bracket.rate;
  }
  return brackets[brackets.length - 1].rate;
}

// Gross tax on taxable income from a year's brackets (before rebates).
export function computeGrossTax(taxableIncome: number, brackets: TaxBracket[]): number {
  for (let i = 0; i < brackets.length; i++) {
    const bracket = brackets[i];
    if (taxableIncome <= bracket.limit) {
      const lowerLimit = i === 0 ? 0 : brackets[i - 1].limit;
      return Math.round(bracket.base + (taxableIncome - lowerLimit) * bracket.rate);
    }
  }
  return 0; // unreachable — the top bracket's limit is Infinity
}

// Tax the deductions actually save: tax on income minus tax on (income -
// deductions), both after the primary rebate. Someone with no income, or
// income below the tax threshold, pays no tax either way, so saves R0 — the
// old "deductions × marginal rate" showed 18% for them.
export function estimateTaxSaving(deductions: number, income: number, taxYear: string = TAX_YEAR): number {
  const { brackets, rebates } = taxDataForYear(taxYear);
  const taxOn = (n: number) => Math.max(0, computeGrossTax(Math.max(0, n), brackets) - rebates.primary);
  return Math.max(0, taxOn(income) - taxOn(income - Math.max(0, deductions)));
}

// S6A medical scheme fees tax credit for a given tax year — a fixed monthly
// amount for the taxpayer (or taxpayer + first dependant if there's exactly
// one), a combined rate for taxpayer + one dependant, and a flat amount per
// additional dependant, annualised (×12).
export function medicalTaxCreditForYear(numDependants: number, taxYear: string): number {
  const { medicalCredit } = taxDataForYear(taxYear);
  const annual = (monthly: number) => monthly * 12;
  if (numDependants <= 0) return annual(medicalCredit.taxpayerOrSoleDependant);
  if (numDependants === 1) return annual(medicalCredit.taxpayerPlusOneDependant);
  return annual(medicalCredit.taxpayerPlusOneDependant) + (numDependants - 1) * annual(medicalCredit.additionalDependant);
}

// S11F retirement annuity deduction cap for a given tax year: the lesser of
// 27.5% of the greater of remuneration or taxable income, and the year's
// absolute Rand cap. Caller is responsible for passing
// max(remuneration, pre-RA taxable income) per SARS's own rule.
export function raDeductionCap(incomeForCapPurposes: number, taxYear: string): number {
  const { raDeductionAnnualCap } = taxDataForYear(taxYear);
  return Math.min(Math.round(incomeForCapPurposes * RETIREMENT_DEDUCTION_SHARE), raDeductionAnnualCap);
}

// Retirement fund lump sum benefit / severance benefit table (Second
// Schedule to the Income Tax Act). Applies to lump sums taken AT retirement,
// on death, or as a severance/retrenchment benefit — e.g. source code 3901
// on an IRP5/tax directive. Does NOT apply to a pre-retirement withdrawal
// (resigning and cashing out a fund), which uses a separate, much less
// generous table starting at R27,500 tax-free — this app does not model
// withdrawal benefits, only retirement/severance ones.
// Confirmed unchanged from 2024/25 through 2027/28 — see SARS Budget 2026
// FAQ (sars.gov.za) and sars.gov.za/tax-rates/income-tax/retirement-lump-sum-benefits.
// Re-verify after each Budget Speech, same as TAX_DATA_BY_YEAR above.
export const RETIREMENT_SEVERANCE_LUMP_SUM_TABLE: TaxBracket[] = [
  { limit: 550000, rate: 0, base: 0 },
  { limit: 770000, rate: 0.18, base: 0 },
  { limit: 1155000, rate: 0.27, base: 39600 },
  { limit: Infinity, rate: 0.36, base: 143550 },
];

function lumpSumBracketTax(amount: number): number {
  const clamped = Math.max(0, amount);
  for (let i = 0; i < RETIREMENT_SEVERANCE_LUMP_SUM_TABLE.length; i++) {
    const bracket = RETIREMENT_SEVERANCE_LUMP_SUM_TABLE[i];
    if (clamped <= bracket.limit) {
      const lowerLimit = i === 0 ? 0 : RETIREMENT_SEVERANCE_LUMP_SUM_TABLE[i - 1].limit;
      return bracket.base + (clamped - lowerLimit) * bracket.rate;
    }
  }
  return 0; // unreachable — top bracket's limit is Infinity
}

// Tax on a retirement/severance lump sum, taxed entirely separately from
// normal income (it must NOT be added to salary/other income and run
// through the normal brackets — that was the bug this function replaces).
// SARS applies the table to the *cumulative* total of all qualifying lump
// sums received since 1 October 2007, then subtracts what the table would
// have charged on lump sums already received, so the R550,000 tax-free
// amount is a lifetime total, not a per-payout allowance.
// `priorLumpSums` = Rand total of qualifying lump sums already received in
// earlier years; pass 0 if this is the person's first one.
export function retirementSeveranceLumpSumTax(thisLumpSum: number, priorLumpSums: number = 0): number {
  const lumpSum = Math.max(0, thisLumpSum);
  if (lumpSum === 0) return 0;
  const prior = Math.max(0, priorLumpSums);
  const taxOnCumulative = lumpSumBracketTax(prior + lumpSum);
  const taxOnPrior = lumpSumBracketTax(prior);
  return Math.max(0, Math.round(taxOnCumulative - taxOnPrior));
}

// No SARS per-km mileage rate lives here on purpose. The prescribed rate
// (and the deemed-cost table) only apply to employees receiving a travel
// allowance (s8(1)(b)). MyExpense's users are self-employed and claim under
// s11(a): actual vehicle costs × the business-use % from their logbook
// (business km ÷ odometer total km; see logbookBusinessUse in
// stores/vehicleStore.ts). The app previously valued trips at R/km, which
// risked double-claiming alongside actual vehicle costs.

// VAT rate
export const VAT_RATE = 0.15;

// TFSA (Tax Free Savings Account) limits — 2026/27, effective 1 March 2026
// per the 25 Feb 2026 Budget Speech (raised from R36,000). Flat constants,
// not year-keyed like TAX_DATA_BY_YEAR above — re-verify against
// sars.gov.za/types-of-tax/personal-income-tax/tax-free-investments after
// each Budget Speech, same as everything else in this file. Verified
// against SARS's own site and National Treasury's 2026 Budget tax guide
// 24 Aug 2026.
export const TFSA_ANNUAL_CAP = 46_000;    // annual contribution limit (raised from R36,000 for 2026/27)
export const TFSA_LIFETIME_CAP = 500_000; // lifetime cap — unchanged

// SBC (Small Business Corporation) tax thresholds — years of assessment
// ending 1 Apr 2026 to 31 Mar 2027 (i.e. the 2026/27 tax year). Verified
// against SARS's Budget 2026 FAQ page 24 Aug 2026 — re-verify after each
// Budget Speech, same as TAX_DATA_BY_YEAR above.
export const SBC_TURNOVER_LIMIT = 20_000_000; // qualifying turnover < R20M — unchanged
export const SBC_BRACKETS = [
  { limit: 99_000,   rate: 0,    base: 0      },
  { limit: 365_000,  rate: 0.07, base: 0      },
  { limit: 550_000,  rate: 0.21, base: 18_620 },
  { limit: Infinity, rate: 0.27, base: 57_470 },
];
/** The SBC_BRACKETS above are confirmed only for these year-ends (SARS,
 *  confirmed again 30 Dec 2026). A company year ending outside this range
 *  never uses them. */
export const SBC_BRACKETS_YEAR_ENDS = { from: "2026-04-01", to: "2027-03-31" } as const;

/** The SBC table for a company year ending on `yearEndIso` ("YYYY-MM-DD"),
 *  or null when the app has no confirmed table for that year. */
export function sbcBracketsFor(yearEndIso: string): TaxBracket[] | null {
  const d = yearEndIso.slice(0, 10);
  return d >= SBC_BRACKETS_YEAR_ENDS.from && d <= SBC_BRACKETS_YEAR_ENDS.to ? SBC_BRACKETS : null;
}

// Turnover tax (micro businesses) — 2027 year of assessment (1 Mar 2026 to
// 28 Feb 2027), per the 2026 Budget: tax-free amount raised from R335,000 to
// R600,000 and the qualifying turnover from R1 million to R2.3 million,
// effective 1 April 2026 for companies. Verified against
// sars.gov.za/tax-rates/turnover-tax and sars.gov.za/types-of-tax/turnover-tax
// on 23 Dec 2026. Re-verify after each Budget Speech.
export const TURNOVER_TAX_LIMIT = 2_300_000; // qualifying turnover up to R2.3M
export const TURNOVER_TAX_BRACKETS: TaxBracket[] = [
  { limit: 600_000,   rate: 0,    base: 0      },
  { limit: 950_000,   rate: 0.01, base: 0      },
  { limit: 1_400_000, rate: 0.02, base: 3_500  },
  { limit: Infinity,  rate: 0.03, base: 12_500 },
];
/** A person on turnover tax may not have sold business assets (other than
 *  movable assets used in the business) for more than this over the current
 *  year and the two before it. SARS turnover tax quick test, checked
 *  30 Dec 2026. */
export const TURNOVER_ASSET_DISPOSAL_LIMIT = 1_500_000;
/** Taxation Laws Amendment Bill 2026 (B32-2026): passed by the National
 *  Assembly on 3 Dec 2026, not yet signed (checked 2 Jan 2027). Once it is
 *  law, set true: a person or company may choose turnover tax any time
 *  before the tax year ends (from 1 Jan 2027), and a company no longer needs
 *  a February year-end. Until then the current rules apply. */
export const TAXATION_LAWS_2026_IN_FORCE = false;
/** Share of what a business on turnover tax receives for selling business
 *  property or other business assets (not shares, crypto or other financial
 *  instruments) that is added to taxable turnover. The capital gain itself
 *  is then left out of capital gains tax. Income Tax Act Sixth Schedule
 *  para 6(a) and Eighth Schedule para 57A; TT03 "Add: 50% of sale of
 *  business assets". Checked 1 Jan 2027. */
export const TURNOVER_CAPITAL_SHARE = 0.5;
/** Most of a person's business receipts that may come from professional
 *  services. SARS turnover tax quick test, checked 30 Dec 2026. */
export const TURNOVER_PROFESSIONAL_SHARE = 0.2;
/** The individual tax year the TURNOVER_TAX_BRACKETS above are for. Other
 *  years get no turnover tax figure rather than a wrong one. */
export const TURNOVER_TAX_RATES_YEAR = "2026/27";
// ─── Interest exemption (Phase 2 extra) ──────────────────────────────────────
// Interest earned in South Africa is tax-free up to a yearly amount, which
// depends on age on the last day of the tax year (s10(1)(i)). Foreign
// interest doesn't get it. Unchanged in Budget 2026.
// Amounts: INTEREST_EXEMPTION_UNDER_65 and INTEREST_EXEMPTION_FROM_65 below.
export const INTEREST_EXEMPTION_SOURCE = "SARS, Interest and dividends (tax rates)";
export const INTEREST_EXEMPTION_CHECKED = "31 Dec 2026";

/** The tax-free part of South African interest for the year. */
export function interestExemption(interest: number, age: number | null): number {
  const cap = age !== null && age >= 65 ? INTEREST_EXEMPTION_FROM_65 : INTEREST_EXEMPTION_UNDER_65;
  return Math.min(Math.max(0, interest), cap);
}

export const TURNOVER_TAX_SOURCE = "SARS turnover tax rates, 2027 tax year";
export const TURNOVER_TAX_CHECKED = "23 Dec 2026";

// S10(1)(o) foreign income exemption — verified unchanged for 2026/27
// against multiple sources 24 Aug 2026.
export const FOREIGN_INCOME_EXEMPTION = 1_250_000; // first R1.25M exempt for qualifying employees
export const FOREIGN_DAYS_REQUIRED = 183;           // days outside SA in aggregate
export const FOREIGN_CONTINUOUS_DAYS = 60;          // consecutive days required

// ─── Foreign employment income exemption (s10(1)(o)(ii)) ─────────────────────
// Employment income earned outside South Africa is exempt, up to this much a
// year, when the employee was outside SA for more than 183 full days in total
// and more than 60 full days in a row, in any 12-month period. Years of
// assessment from 1 March 2020. Source: SARS "Foreign Employment Income
// Exemption" page and FAQ (IT-G29), Interpretation Note 16 (Issue 4) —
// verified 10 Dec 2026.
export const FOREIGN_EMPLOYMENT_EXEMPTION_CAP = 1250000;
export const FOREIGN_EMPLOYMENT_MIN_DAYS = 183; // more than this many full days
export const FOREIGN_EMPLOYMENT_MIN_STRETCH = 60; // more than this many in a row

// ─── Section 18A donations ───────────────────────────────────────────────────
// Donations with a section 18A receipt are deductible up to 10% of taxable
// income worked out before them (after retirement contributions). The rest
// carries over to next year. Source: SARS "Donations tax deduction" (s18A).
export const DONATIONS_DEDUCTION_SHARE = 0.1;

// ─── Tax breaks for individuals (Phase 2, brief phase 6: F4 to F11) ───────────
// Reference figures the Tax breaks cards show, for the 2027 year of
// assessment (1 March 2026 to 28 February 2027). Checked against SARS on
// 30 Dec 2026: Budget 2026 FAQ, capital gains tax, donations tax, estate
// duty, interest and dividends, and retirement pages. Re-verify after each
// Budget Speech.
export const TAX_BREAKS_CHECKED = "30 Dec 2026";

/** Capital gain on selling your main home that is not taxed (R3 million from
 *  the 2027 year of assessment; R2 million before). */
export const CGT_PRIMARY_RESIDENCE_EXCLUSION = 3_000_000;
/** Capital gains and losses a person disregards each year (2027: R50 000). */
export const CGT_ANNUAL_EXCLUSION = 50_000;
/** Share of a person's net capital gain added to taxable income (40%;
 *  companies 80%). SARS capital gains tax page, checked 1 Jan 2027. */
export const CGT_INCLUSION_RATE_PERSON = 0.4;
/** Share of a company's net capital gain added to its taxable income (80%).
 *  No annual exclusion for a company. SARS capital gains tax page, checked
 *  1 Jan 2027. */
export const CGT_INCLUSION_RATE_COMPANY = 0.8;

/** Donations tax: what a person may give away each year without it, and the
 *  rates above that (20%, and 25% on the part above R30 million). */
export const DONATIONS_TAX_PERSON_EXEMPTION = 150_000;
export const DONATIONS_TAX_RATE = 0.2;
export const DONATIONS_TAX_HIGH_RATE = 0.25;
export const DONATIONS_TAX_HIGH_FROM = 30_000_000;

/** Estate duty: the first part of an estate not taxed, and the rates on the
 *  rest (20%, and 25% on the part above R30 million). */
export const ESTATE_DUTY_ABATEMENT = 3_500_000;
export const ESTATE_DUTY_RATE = 0.2;
export const ESTATE_DUTY_HIGH_RATE = 0.25;
export const ESTATE_DUTY_HIGH_FROM = 30_000_000;

/** Interest from South Africa a person earns tax-free each year. */
export const INTEREST_EXEMPTION_UNDER_65 = 23_800;
export const INTEREST_EXEMPTION_FROM_65 = 34_500;

/** Retirement fund contributions: the share of income that can be deducted
 *  (the yearly rand cap is raDeductionAnnualCap in TAX_DATA_BY_YEAR). */
export const RETIREMENT_DEDUCTION_SHARE = 0.275;
/** Cash taken at retirement that is not taxed, over a lifetime: the 0% band
 *  of the lump sum table above. */
export const RETIREMENT_LUMP_SUM_TAX_FREE = RETIREMENT_SEVERANCE_LUMP_SUM_TABLE[0].limit;
