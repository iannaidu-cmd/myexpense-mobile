// ─── Assets and what the company can claim on them (Phase 2, part 5: C5) ──────
// Things a company buys to use for years are not expenses: their cost is
// claimed bit by bit as capital allowances. The owner picks the asset class;
// the way it is claimed comes from the class and the small business check
// (C3), and is saved with the asset so it never changes under it.
//
// Rules (Income Tax Act):
// - Small business asset: a small business corporation claims 50%, 30%, 20%
//   over three years (s12E(1A)); otherwise wear and tear over its useful
//   life (s11(e)).
// - Low-value item under R7 000: written off in full in the year it is used
//   (SARS Interpretation Note 47).
// - Manufacturing: a small business corporation writes it off in full
//   (s12E(1)); otherwise 40%, 20%, 20%, 20% when new, 20% a year for five
//   years when used (s12C).
// - Commercial building: 5% a year (s13quin).
// - Renewable energy: solar of 1 MW or less in full, other renewable
//   energy 50%, 30%, 20% (s12B).
// - Building in a special economic zone: 10% a year (s12S). VERIFY.
// - Building in an urban development zone: 20% in the first year, then 8% a
//   year for ten years (s13quat, new buildings). VERIFY.
// - Other: wear and tear over its useful life (s11(e)), apportioned for the
//   months used in the first year.
// s12E, s12C and s12B allowances are not apportioned for part of a year.
//
// Selling: no allowance in the year of sale. Sold for more than what is left
// to claim (the tax value), the difference up to the cost counts as income
// (recoupment, s8(4)(a)); sold for less, the shortfall is a deduction
// (s11(o)), except on buildings.
// ─────────────────────────────────────────────────────────────────────────────

import { companyYearFor, type CompanyYear } from "@/lib/companyYear";

export type AssetClass =
  | "small_business"
  | "low_value"
  | "manufacturing"
  | "commercial_building"
  | "renewable"
  | "sez_building"
  | "udz_building"
  | "other";

export type AllowanceMethod =
  | "full"
  | "s12e_50_30_20"
  | "s12b_50_30_20"
  | "s12c_new"
  | "s12c_used"
  | "s13quin"
  | "s12s"
  | "s13quat"
  | "wear_and_tear";

/** Items under this are written off in full (Interpretation Note 47). */
export const LOW_VALUE_LIMIT = 7000;

export interface ClassInfo {
  title: string;
  /** One line under the title in the class picker. */
  line: string;
  source: string;
  /** null = still to be confirmed with SARS. */
  checked: string | null;
}

const CHECKED = "30 Dec 2026";

export const ASSET_CLASSES: Record<AssetClass, ClassInfo> = {
  small_business: {
    title: "Small business asset",
    line: "100%, or 50/30/20 over three years",
    source: "SARS small business corporation guide (Interpretation Note 9)",
    checked: CHECKED,
  },
  low_value: {
    title: "Low-value item under R7,000",
    line: "Written off in full this year",
    source: "SARS Interpretation Note 47, wear and tear",
    checked: CHECKED,
  },
  manufacturing: {
    title: "Manufacturing",
    line: "Written off faster",
    source: "Income Tax Act s12C and s12E",
    checked: CHECKED,
  },
  commercial_building: {
    title: "Commercial building",
    line: "A small part each year",
    source: "SARS Interpretation Note 107, commercial buildings (s13quin)",
    checked: CHECKED,
  },
  renewable: {
    title: "Renewable energy",
    line: "Written off faster",
    source: "SARS guide on assets used to generate electricity (s12B)",
    checked: CHECKED,
  },
  sez_building: {
    title: "Building in a special economic zone",
    line: "A small part each year",
    source: "Income Tax Act s12S",
    checked: null,
  },
  udz_building: {
    title: "Building in an urban development zone",
    line: "Tax break for inner-city buildings",
    source: "SARS guide to the urban development zone allowance (s13quat)",
    checked: null,
  },
  other: {
    title: "Other",
    line: "Wear and tear over its useful life",
    source: "SARS Interpretation Note 47, wear and tear",
    checked: CHECKED,
  },
};

export const CLASS_ORDER: AssetClass[] = [
  "small_business",
  "low_value",
  "manufacturing",
  "commercial_building",
  "renewable",
  "sez_building",
  "udz_building",
  "other",
];

/** Classes that need a useful life to work out the claim. */
export function needsUsefulLife(method: AllowanceMethod): boolean {
  return method === "wear_and_tear";
}

/** How the asset is claimed, from its class and the small business check. */
export function allowanceMethod(
  cls: AssetClass,
  opts: { sbc: boolean; newAndUnused?: boolean; smallSolar?: boolean },
): AllowanceMethod {
  switch (cls) {
    case "low_value":
      return "full";
    case "small_business":
      return opts.sbc ? "s12e_50_30_20" : "wear_and_tear";
    case "manufacturing":
      return opts.sbc ? "full" : opts.newAndUnused === false ? "s12c_used" : "s12c_new";
    case "commercial_building":
      return "s13quin";
    case "renewable":
      return opts.smallSolar ? "full" : "s12b_50_30_20";
    case "sez_building":
      return "s12s";
    case "udz_building":
      return "s13quat";
    default:
      return "wear_and_tear";
  }
}

/** "Over 3 years: half, then 30%, then 20%" */
export function methodLine(method: AllowanceMethod, usefulLife?: number | null): string {
  switch (method) {
    case "full":
      return "All of it this year";
    case "s12e_50_30_20":
    case "s12b_50_30_20":
      return "Over 3 years: half, then 30%, then 20%";
    case "s12c_new":
      return "Over 4 years: 40%, then 20% a year";
    case "s12c_used":
      return "Over 5 years: 20% a year";
    case "s13quin":
      return "5% a year, over 20 years";
    case "s12s":
      return "10% a year, over 10 years";
    case "s13quat":
      return "20% the first year, then 8% a year for 10 years";
    case "wear_and_tear":
      return usefulLife ? `Over ${usefulLife} years, an equal part each year` : "Over its useful life, an equal part each year";
  }
}

/** Short name of the rule, for the ITR14 worksheet. */
export function methodShort(method: AllowanceMethod, usefulLife?: number | null): string {
  switch (method) {
    case "full":
      return "Written off in full";
    case "s12e_50_30_20":
      return "s12E, 50/30/20";
    case "s12b_50_30_20":
      return "s12B, 50/30/20";
    case "s12c_new":
      return "s12C, 40/20/20/20";
    case "s12c_used":
      return "s12C, 20% a year";
    case "s13quin":
      return "s13quin, 5% a year";
    case "s12s":
      return "s12S, 10% a year";
    case "s13quat":
      return "s13quat, 20% then 8%";
    case "wear_and_tear":
      return `Wear and tear allowance (s11(e)), ${usefulLife ?? "?"} years`;
  }
}

/** Shares of cost by year of use (1 = the year it is first used). */
function schedule(method: AllowanceMethod): number[] {
  switch (method) {
    case "full":
      return [1];
    case "s12e_50_30_20":
    case "s12b_50_30_20":
      return [0.5, 0.3, 0.2];
    case "s12c_new":
      return [0.4, 0.2, 0.2, 0.2];
    case "s12c_used":
      return [0.2, 0.2, 0.2, 0.2, 0.2];
    case "s13quin":
      return Array(20).fill(0.05);
    case "s12s":
      return Array(10).fill(0.1);
    case "s13quat":
      return [0.2, ...Array(10).fill(0.08)];
    default:
      return [];
  }
}

const isBuilding = (m: AllowanceMethod) => m === "s13quin" || m === "s12s" || m === "s13quat";

export interface AssetInput {
  cost: number;
  /** "YYYY-MM-DD" */
  in_use_on: string;
  method: AllowanceMethod;
  useful_life_years: number | null;
  sold_on: string | null;
  sold_for: number | null;
}

export interface AssetYear {
  /** Capital allowance claimed this year. */
  allowance: number;
  /** Sale price over the tax value, up to cost: counts as income. */
  recoupment: number;
  /** Tax value over the sale price: a deduction. */
  lossOnSale: number;
  /** What is left to claim at the start of the year. */
  taxValueAtStart: number;
  /** 1 = the year first used; 0 or less = not yet in use. */
  yearOfUse: number;
  sold: boolean;
}

const parse = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Allowance for the n-th year of use, before any sale. */
function allowanceInYear(a: AssetInput, yearEndMonth: number, n: number): number {
  if (n < 1) return 0;
  if (a.method === "wear_and_tear") {
    const life = Math.max(a.useful_life_years ?? 0, 1);
    const yearly = a.cost / life;
    const first = companyYearFor(yearEndMonth, parse(a.in_use_on));
    const inUse = parse(a.in_use_on);
    // Months used in the first year, counting the month it went into use.
    const months =
      (first.end.getFullYear() - inUse.getFullYear()) * 12 + (first.end.getMonth() - inUse.getMonth()) + 1;
    const firstClaim = yearly * Math.min(Math.max(months, 1), 12) / 12;
    let claimed = 0;
    for (let k = 1; k < n; k++) claimed += k === 1 ? firstClaim : yearly;
    const want = n === 1 ? firstClaim : yearly;
    return Math.max(Math.min(want, a.cost - claimed), 0);
  }
  return a.cost * (schedule(a.method)[n - 1] ?? 0);
}

/** One asset in one financial year of the company. */
export function assetYear(a: AssetInput, yearEndMonth: number, year: CompanyYear): AssetYear {
  const firstEnd = companyYearFor(yearEndMonth, parse(a.in_use_on)).endYear;
  const n = year.endYear - firstEnd + 1;
  let claimed = 0;
  for (let k = 1; k < n; k++) claimed += allowanceInYear(a, yearEndMonth, k);
  const taxValueAtStart = round2(Math.max(a.cost - claimed, 0));
  const empty = { allowance: 0, recoupment: 0, lossOnSale: 0, taxValueAtStart, yearOfUse: n, sold: false };
  if (n < 1) return { ...empty, taxValueAtStart: a.cost };

  if (a.sold_on) {
    const soldEnd = companyYearFor(yearEndMonth, parse(a.sold_on)).endYear;
    if (soldEnd < year.endYear) return { ...empty, taxValueAtStart: 0, sold: true };
    if (soldEnd === year.endYear) {
      const price = Math.max(a.sold_for ?? 0, 0);
      return {
        ...empty,
        sold: true,
        recoupment: round2(Math.max(Math.min(price, a.cost) - taxValueAtStart, 0)),
        lossOnSale: isBuilding(a.method) ? 0 : round2(Math.max(taxValueAtStart - price, 0)),
      };
    }
  }
  return { ...empty, allowance: round2(allowanceInYear(a, yearEndMonth, n)) };
}

export interface AssetsYearTotals {
  allowances: number;
  recoupments: number;
  lossesOnSale: number;
  /** What comes off taxable income: allowances and losses less recoupments. */
  net: number;
}

export function assetsYearTotals(assets: AssetInput[], yearEndMonth: number, year: CompanyYear): AssetsYearTotals {
  let allowances = 0;
  let recoupments = 0;
  let lossesOnSale = 0;
  for (const a of assets) {
    const y = assetYear(a, yearEndMonth, year);
    allowances += y.allowance;
    recoupments += y.recoupment;
    lossesOnSale += y.lossOnSale;
  }
  return {
    allowances: round2(allowances),
    recoupments: round2(recoupments),
    lossesOnSale: round2(lossesOnSale),
    net: round2(allowances + lossesOnSale - recoupments),
  };
}
