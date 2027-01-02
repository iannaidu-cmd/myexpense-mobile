// ─── Turnover tax for people who work for themselves (Phase 2, F2 and F3) ────
// The SARS quick test for a natural person, in plain words, and the
// comparison with normal income tax worked out on the person's own records.
// Rules (SARS turnover tax quick test and TT01 guide, checked 30 Dec 2026):
//  - sales of R2.3 million or less a year;
//  - not more than 20% of business receipts from professional services;
//  - no shares in companies other than the kinds SARS allows;
//  - not a labour broker without an exemption certificate;
//  - in a partnership: every partner is a person, and this is the only
//    partnership the person is in;
//  - not sold business assets (movable or immovable, not shares or crypto)
//    for more than R1.5 million over this year and the two before it;
//  - never registered for turnover tax before (a business that leaves can't
//    come back).
// Salary and investment income (interest, rent, dividends) stay under normal
// income tax and are not part of the sales figure.
// ─────────────────────────────────────────────────────────────────────────────

import type { CheckResult } from "@/lib/companyChecks";
import { turnoverTaxEstimate } from "@/lib/companyTax";
import { classifyIncome } from "@/lib/itr12Summary";
import { calculateTaxLiability, type TaxLiabilityInput } from "@/lib/taxLiability";
import {
  TURNOVER_ASSET_DISPOSAL_LIMIT,
  TURNOVER_PROFESSIONAL_SHARE,
  TURNOVER_TAX_LIMIT,
} from "@/lib/taxRules";
import { incomeExVat } from "@/lib/vat";

export interface PersonalTurnoverAnswers {
  sales_under_limit: boolean | null;
  professional_over_20: boolean | null;
  unlisted_shares: boolean | null;
  labour_broker_no_certificate: boolean | null;
  registered_before: boolean | null;
  in_partnership: boolean | null;
  /** Asked only when in_partnership is true. */
  partners_all_people: boolean | null;
  /** Asked only when in_partnership is true. */
  only_partnership: boolean | null;
  assets_sold_over_limit: boolean | null;
}

export const EMPTY_PERSONAL_TURNOVER_ANSWERS: PersonalTurnoverAnswers = {
  sales_under_limit: null,
  professional_over_20: null,
  unlisted_shares: null,
  labour_broker_no_certificate: null,
  registered_before: null,
  in_partnership: null,
  partners_all_people: null,
  only_partnership: null,
  assets_sold_over_limit: null,
};

/** The fields SARS counts as professional services (TT01 guide). The first
 *  list is what freelancers most often do. */
export const PROFESSIONAL_SERVICES_COMMON = [
  "Consulting",
  "information technology",
  "management",
  "education",
  "engineering",
  "translation",
  "research",
  "health",
];
export const PROFESSIONAL_SERVICES_OTHER = [
  "Accounting",
  "actuarial science",
  "architecture",
  "auctioneering",
  "auditing",
  "broadcasting",
  "draftsmanship",
  "financial service broking",
  "journalism",
  "law",
  "real estate broking",
  "sport",
  "surveying",
  "valuation",
  "veterinary science",
];

/** "A, B and C" */
export function listInWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const millions = (n: number) => `R${(n / 1_000_000).toString()} million`;

export function personalTurnoverResult(a: PersonalTurnoverAnswers, sales: number, recordedAssetSales = 0): CheckResult {
  if (a.sales_under_limit === false || sales > TURNOVER_TAX_LIMIT)
    return {
      status: "does_not_qualify",
      reason: `Your sales are over ${millions(TURNOVER_TAX_LIMIT)} a year. Turnover tax is only for sales of ${millions(TURNOVER_TAX_LIMIT)} or less.`,
    };
  if (a.professional_over_20 === true)
    return {
      status: "does_not_qualify",
      reason: `More than ${Math.round(TURNOVER_PROFESSIONAL_SHARE * 100)}% of your income comes from professional services.`,
    };
  if (a.unlisted_shares === true)
    return {
      status: "does_not_qualify",
      reason: "You own shares in a company that is not listed, and they are not one of the kinds SARS allows.",
    };
  if (a.labour_broker_no_certificate === true)
    return { status: "does_not_qualify", reason: "A labour broker without an exemption certificate cannot use turnover tax." };
  if (a.registered_before === true)
    return {
      status: "does_not_qualify",
      reason: "Once a business leaves turnover tax, SARS does not let it register again.",
    };
  if (a.in_partnership === true && a.partners_all_people === false)
    return { status: "does_not_qualify", reason: "Every partner in the partnership has to be a person." };
  if (a.in_partnership === true && a.only_partnership === false)
    return { status: "does_not_qualify", reason: "Someone in more than one partnership cannot use turnover tax." };
  if (a.assets_sold_over_limit === true || recordedAssetSales > TURNOVER_ASSET_DISPOSAL_LIMIT)
    return {
      status: "does_not_qualify",
      reason: `You sold business assets for more than ${millions(TURNOVER_ASSET_DISPOSAL_LIMIT)} over this year and the two before it.`,
    };
  const needed: (keyof PersonalTurnoverAnswers)[] = [
    "sales_under_limit",
    "professional_over_20",
    "unlisted_shares",
    "labour_broker_no_certificate",
    "registered_before",
    "in_partnership",
    "assets_sold_over_limit",
  ];
  if (a.in_partnership === true) needed.push("partners_all_people", "only_partnership");
  if (needed.some((k) => a[k] == null)) return { status: "not_answered" };
  return { status: "may_qualify" };
}

/** Short status for the Tax breaks list (F1). */
export function turnoverStatusLabel(
  answers: Partial<PersonalTurnoverAnswers> | null | undefined,
  registeredOn: string | null | undefined,
  sales: number,
): string {
  if (registeredOn) return "Registered";
  if (!answers) return "Not checked yet";
  const r = personalTurnoverResult({ ...EMPTY_PERSONAL_TURNOVER_ANSWERS, ...answers }, sales);
  return r.status === "may_qualify" ? "May qualify" : r.status === "does_not_qualify" ? "Does not qualify" : "Not finished";
}

// ── Sales and professional services, from the year's income records ────────

interface IncomeRow {
  amount: number | string;
  vat_amount?: number | string | null;
  source?: string | null;
  category?: string | null;
  recoupment_vehicle_id?: string | null;
  professional_service?: boolean | null;
}

export interface SalesSummary {
  /** Business income without VAT: what turnover tax is worked out on. */
  sales: number;
  /** Part of sales marked as professional services. */
  professional: number;
  /** Share of sales marked as professional services, 0 to 1. Null with no sales. */
  professionalShare: number | null;
  /** Business payments not yet marked either way. */
  untagged: number;
}

/** Salary, investment income and vehicle recoupments are not sales. */
export function salesSummary(rows: IncomeRow[]): SalesSummary {
  let sales = 0;
  let professional = 0;
  let untagged = 0;
  for (const r of rows) {
    if (classifyIncome(r) !== "turnover") continue;
    const amt = incomeExVat(r);
    sales += amt;
    if (r.professional_service === true) professional += amt;
    else if (r.professional_service == null) untagged += 1;
  }
  return { sales, professional, professionalShare: sales > 0 ? professional / sales : null, untagged };
}

// ── The comparison (F2 result) ───────────────────────────────────────────────

export interface TurnoverComparison {
  sales: number;
  businessExpenses: number;
  /** Turnover tax on the sales. Null when sales are over the limit. */
  turnoverTax: number | null;
  /** Normal tax on everything else the person earns, when on turnover tax. */
  otherIncomeTax: number;
  /** Total with turnover tax: turnoverTax + otherIncomeTax. */
  withTurnover: number | null;
  /** Total on normal income tax, as Home works it out. */
  withNormal: number;
}

/** Both totals for the tax year. `input` is the estimate Home uses
 *  (services/taxLiabilityService.ts refreshEstimate). On turnover tax the
 *  business profit leaves normal income tax, and the business expenses no
 *  longer count; everything else (salary, interest, rent, retirement and
 *  medical) stays the same. Lump sums are taxed on their own table either
 *  way, so they are left out of both. */
export function turnoverComparison(input: TaxLiabilityInput, sales: number, businessExpenses: number): TurnoverComparison {
  const withNormal = calculateTaxLiability(input).taxAfterCredits;
  const profit = sales - businessExpenses;
  const other = calculateTaxLiability({
    ...input,
    businessTaxableIncome: Math.max(0, input.businessTaxableIncome - profit),
  }).taxAfterCredits;
  const turnoverTax = turnoverTaxEstimate(sales);
  return {
    sales,
    businessExpenses,
    turnoverTax,
    otherIncomeTax: other,
    withTurnover: turnoverTax == null ? null : turnoverTax + other,
    withNormal,
  };
}

