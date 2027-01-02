// ─── Company tax break checks (Phase 2, part 5: C4, C10) ──────────────────────
// The turnover tax check (C4) and the special economic zone check (C10). The
// answers are kept on the company (companies.turnover_tax_answers and
// companies.sez_check) so the tax breaks list (C6) shows each result and
// "Change my answers" opens on what was given.
//
// Turnover tax: SARS "Quick test for individuals and companies"
// (sars.gov.za/types-of-tax/turnover-tax/quick-test-for-individuals-and-companies),
// checked 30 Dec 2026. A company qualifies only if every answer passes:
// qualifying turnover R2.3 million or less, every shareholder a person, no
// shares in other companies apart from the allowed list, investment plus
// professional services income 20% or less, not a personal service provider,
// not a public benefit organisation or club, and a tax year ending on the
// last day of February.
//
// Special economic zones: SARS "Brochure on the special economic zone tax
// incentive" (LAPD-IT-G28A), checked 30 Dec 2026. The six approved zones are
// APPROVED_SEZ in lib/assets.ts. The 15% rate is confirmed by the accountant on
// the ITR14, so the check never changes the tax estimate on Home.
// ─────────────────────────────────────────────────────────────────────────────

import { MONTH_NAMES } from "@/lib/companyYear";
import { TAXATION_LAWS_2026_IN_FORCE, TURNOVER_ASSET_DISPOSAL_LIMIT, TURNOVER_TAX_LIMIT } from "@/lib/taxRules";

export const TURNOVER_CHECK_SOURCE = "SARS turnover tax guide";
export const TURNOVER_CHECK_CHECKED = "30 Dec 2026";
export const TURNOVER_TAX_URL = "https://www.sars.gov.za/types-of-tax/turnover-tax/";
export const TURNOVER_REGISTER_URL = "https://www.sars.gov.za/types-of-tax/turnover-tax/how-to-register/";

/** Shares a company on turnover tax may still own. SARS quick test, in plain words. */
export const TURNOVER_ALLOWED_SHARES = [
  "Companies listed on the stock exchange in South Africa",
  "Unit trusts and other collective investment schemes",
  "Body corporates and share block companies",
  "Venture capital companies",
  "Less than 5% of a social or consumer co-operative",
  "Less than 5% of a co-operative burial society or a primary savings co-operative bank",
  "Friendly societies",
  "A company that has never traded and owned less than R5 000 in total",
  "A company that is being wound up or deregistered",
];

export interface TurnoverAnswers {
  sales_under_limit: boolean | null;
  shareholders_all_people: boolean | null;
  holds_unlisted_shares: boolean | null;
  over_20pct_investment_professional: boolean | null;
  personal_service_provider: boolean | null;
  pbo_or_club: boolean | null;
}

export const EMPTY_TURNOVER_ANSWERS: TurnoverAnswers = {
  sales_under_limit: null,
  shareholders_all_people: null,
  holds_unlisted_shares: null,
  over_20pct_investment_professional: null,
  personal_service_provider: null,
  pbo_or_club: null,
};

export type CheckResult =
  | { status: "may_qualify" }
  | { status: "does_not_qualify"; reason: string }
  | { status: "not_answered" };

/** The turnover tax result. The tax year is read from company details, and
 *  the R2.3 million limit is also tested against the year's income records. */
export function turnoverResult(a: TurnoverAnswers, yearEndMonth: number, yearIncome: number, recordedAssetSales = 0): CheckResult {
  if (!TAXATION_LAWS_2026_IN_FORCE && yearEndMonth !== 2)
    return {
      status: "does_not_qualify",
      reason: `The company's tax year ends in ${MONTH_NAMES[yearEndMonth - 1]}. Turnover tax is only for companies whose tax year ends on the last day of February.`,
    };
  if (a.sales_under_limit === false || yearIncome > TURNOVER_TAX_LIMIT)
    return {
      status: "does_not_qualify",
      reason: "The company's sales are over R2.3 million a year. Turnover tax is only for sales of R2.3 million or less.",
    };
  if (recordedAssetSales > TURNOVER_ASSET_DISPOSAL_LIMIT)
    return {
      status: "does_not_qualify",
      reason: `The company sold business assets for more than R${(TURNOVER_ASSET_DISPOSAL_LIMIT / 1_000_000).toLocaleString("en-ZA")} million over this year and the two before it.`,
    };
  if (a.shareholders_all_people === false)
    return { status: "does_not_qualify", reason: "Every shareholder has to be a person, not a company or trust." };
  if (a.holds_unlisted_shares === true)
    return {
      status: "does_not_qualify",
      reason: "The company owns shares in a company that is not listed, and they are not one of the kinds SARS allows.",
    };
  if (a.over_20pct_investment_professional === true)
    return {
      status: "does_not_qualify",
      reason: "More than 20% of the company's income comes from investments and professional services together.",
    };
  if (a.personal_service_provider === true)
    return { status: "does_not_qualify", reason: "A personal service provider cannot use turnover tax." };
  if (a.pbo_or_club === true)
    return {
      status: "does_not_qualify",
      reason: "Public benefit organisations, recreational clubs and similar bodies cannot use turnover tax.",
    };
  if (Object.values(a).some((v) => v == null)) return { status: "not_answered" };
  return { status: "may_qualify" };
}

// ── Special economic zone (C10) ─────────────────────────────────────────────

export const SEZ_SOURCE = "SARS special economic zones guide";
export const SEZ_CHECKED = "30 Dec 2026";
export const SEZ_GUIDE_URL = "https://www.sars.gov.za/lapd-it-g28a-brochure-on-the-special-economic-zone-tax-incentive";
export const SEZ_RATE = 0.15;

/** Work that cannot use the zone rate. SARS brochure, in plain words. */
export const SEZ_EXCLUDED_WORK = [
  "Making spirits, like distilling or blending",
  "Making wine",
  "Making beer, other malt drinks and malt",
  "Making tobacco products",
  "Making weapons and ammunition",
  "Making bio-fuels, where it harms the country's food supply",
  "Other kinds of work, mostly not manufacturing, that the government lists in a notice (Government Gazette 39930)",
];

/** zone is one of APPROVED_SEZ or "none". */
export interface SezCheck {
  zone: string | null;
  work_allowed: boolean | null;
}

export type SezResult = { status: "check_needed" } | { status: "does_not_apply"; reason: string } | { status: "not_answered" };

export function sezResult(c: SezCheck | null | undefined): SezResult {
  if (!c || c.zone == null) return { status: "not_answered" };
  if (c.zone === "none")
    return { status: "does_not_apply", reason: "The company does not work from an approved special economic zone." };
  if (c.work_allowed === false)
    return { status: "does_not_apply", reason: "The company's type of work cannot use the zone rate." };
  if (c.work_allowed == null) return { status: "not_answered" };
  return { status: "check_needed" };
}

// ── Donations by the company (C6) ───────────────────────────────────────────
// SARS donations tax page (sars.gov.za/types-of-tax/donations-tax), checked
// 30 Dec 2026: from 1 March 2026 a person's first R150 000 a year is exempt;
// a company is exempt only on casual gifts of up to R20 000 a year in total.

export const COMPANY_DONATIONS_EXEMPT = 20_000;
export const PERSON_DONATIONS_EXEMPT = 150_000;
export const DONATIONS_TAX_SOURCE = "SARS donations tax guide";
export const DONATIONS_TAX_CHECKED = "30 Dec 2026";
export const DONATIONS_TAX_URL = "https://www.sars.gov.za/types-of-tax/donations-tax/";
