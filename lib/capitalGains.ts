// ─── Things you sold: capital gains for a person (Phase 2, SARS coverage) ────
// When a person sells shares, crypto, property or a business asset for more
// than it cost, part of the profit is taxed. Rules (SARS capital gains tax
// page and the Eighth Schedule, checked 1 Jan 2027):
//  - Gain or loss = what it sold for, less what it cost (base cost) and the
//    costs of selling it (agent's commission, transfer fees, broker fees).
//  - Main home: the first R3 million of the gain (or loss) is left out.
//  - Annual exclusion: the first R50 000 of the year's total gain (or loss)
//    is left out. Only in a year with a sale.
//  - Last year's unused capital loss comes off this year's gain. What is
//    left over carries on to the next year.
//  - 40% of the net gain is added to taxable income.
// Things used privately, like a car, furniture or clothes, are left out by
// SARS and are not added here. Someone who trades crypto or shares often to
// make a profit has business income instead: that goes in as income.
//
// The tax year of a sale is the year of the day it was sold (1 March to the
// end of February). Years are worked out in order from the first sale, so a
// loss carries forward without being typed in.
// ─────────────────────────────────────────────────────────────────────────────
import { companyYearFor } from "@/lib/companyYear";
import {
  CGT_ANNUAL_EXCLUSION,
  CGT_INCLUSION_RATE_COMPANY,
  CGT_INCLUSION_RATE_PERSON,
  CGT_PRIMARY_RESIDENCE_EXCLUSION,
  TURNOVER_CAPITAL_SHARE,
  taxYearForDate,
} from "@/lib/taxRules";

export type DisposalKind = "shares" | "crypto" | "property" | "main_home" | "business_asset" | "other";

export const DISPOSAL_KINDS: { value: DisposalKind; title: string; sub: string }[] = [
  { value: "shares", title: "Shares or unit trusts", sub: "Outside a tax-free savings account" },
  { value: "crypto", title: "Crypto", sub: "Bitcoin and other crypto, swapped or sold" },
  { value: "main_home", title: "Your main home", sub: "The home you lived in" },
  { value: "property", title: "Other property", sub: "A holiday home, plot or rental property" },
  { value: "business_asset", title: "Something from your business", sub: "Equipment, a vehicle or goodwill" },
  { value: "other", title: "Something else", sub: "Collectibles, gold, foreign shares" },
];

export interface Disposal {
  id: string;
  kind: DisposalKind;
  description: string;
  acquired_on: string | null;
  sold_on: string;
  proceeds: number;
  base_cost: number;
  selling_costs: number;
}

export interface DisposalResult {
  disposal: Disposal;
  /** Proceeds less base cost and selling costs. */
  gain: number;
  /** The gain after the main home exclusion (same as gain otherwise). */
  counted: number;
}

export interface CapitalGainYear {
  taxYear: string;
  rows: DisposalResult[];
  /** Sum of the counted gains and losses. */
  total: number;
  /** The part of the annual exclusion used (0 to R50 000). */
  annualExclusionUsed: number;
  /** Unused loss from earlier years, as a positive number. */
  lossBroughtForward: number;
  /** Net gain after last year's loss (0 when there is a loss). */
  netGain: number;
  /** 40% of the net gain: the amount added to taxable income. */
  taxableCapitalGain: number;
  /** Unused loss that carries to next year, as a positive number. */
  lossCarriedForward: number;
  /** ITR12 totals: proceeds and base cost (including selling costs). */
  local: { proceeds: number; baseCost: number };
  crypto: { proceeds: number; baseCost: number };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const startYearOf = (taxYear: string) => parseInt(taxYear.split("/")[0], 10);
const label = (start: number) => `${start}/${String(start + 1).slice(-2)}`;

/** The kinds a company can sell: no main home, and "the business" wording. */
export const COMPANY_DISPOSAL_KINDS: { value: DisposalKind; title: string; sub: string }[] = DISPOSAL_KINDS
  .filter((k) => k.value !== "main_home")
  .map((k) => (k.value === "business_asset"
    ? { ...k, title: "Something the business used", sub: "Equipment, a vehicle, a building or goodwill" }
    : k.value === "property"
      ? { ...k, sub: "Land, a building or a rental property" }
      : k.value === "other"
        ? { ...k, sub: "Collectibles, gold or anything else. Shares go under Shares." }
        : k));

/** Shares and crypto are financial instruments: never part of turnover tax. */
export const isFinancialInstrument = (k: DisposalKind) => k === "shares" || k === "crypto";

/** Sales that turnover tax takes in (Sixth Schedule para 6): for a company,
 *  anything but shares and crypto; for a person, things from the business. */
export function countsForTurnover(d: Pick<Disposal, "kind">, company: boolean): boolean {
  return company ? !isFinancialInstrument(d.kind) : d.kind === "business_asset";
}

/** 50% of what those sales brought in: added to taxable turnover. */
export function turnoverCapitalReceipts(sold: Disposal[], company: boolean): number {
  const total = sold.filter((d) => countsForTurnover(d, company)).reduce((s, d) => s + Number(d.proceeds), 0);
  return round2(total * TURNOVER_CAPITAL_SHARE);
}

export const disposalTaxYear = (d: Pick<Disposal, "sold_on">) => taxYearForDate(d.sold_on);

/** "2026/27" moved by `by` years ("2025/26" for -1). */
export const shiftYearLabel = (label: string, by: number) => {
  const first = Number(label.slice(0, 4)) + by;
  return `${first}/${String(first + 1).slice(-2)}`;
};

/** The full selling price of business assets, movable or immovable (property,
 *  vehicles, equipment, goodwill), sold over this year and the two before it,
 *  or since `fromYear` when registered for less than three years. Shares and
 *  crypto (financial instruments), private things and trading stock (income,
 *  never recorded here) don't count. Used by the registration checks and the
 *  Things sold warning; over TURNOVER_ASSET_DISPOSAL_LIMIT the business can't
 *  use turnover tax (Sixth Schedule para 3, SARS turnover tax guide). */
export function turnoverSalesThreeYears(
  all: Disposal[],
  company: boolean,
  yearLabel: string,
  yearOf: (d: Disposal) => string = disposalTaxYear,
  fromYear: string | null = null,
): number {
  const years = new Set(
    [yearLabel, shiftYearLabel(yearLabel, -1), shiftYearLabel(yearLabel, -2)].filter((y) => !fromYear || y >= fromYear),
  );
  return round2(all.filter((d) => countsForTurnover(d, company) && years.has(yearOf(d))).reduce((s, d) => s + Number(d.proceeds), 0));
}

export function disposalGain(d: Disposal): number {
  return round2(Number(d.proceeds) - Number(d.base_cost) - Number(d.selling_costs ?? 0));
}

/** Person: R50 000 a year left out, 40% taxed, main home exclusion.
 *  Company: no exclusions, 80% taxed (it has no main home). */
export interface GainRules {
  annualExclusion: number;
  rate: number;
  mainHome: boolean;
}
export const PERSON_GAIN_RULES: GainRules = { annualExclusion: CGT_ANNUAL_EXCLUSION, rate: CGT_INCLUSION_RATE_PERSON, mainHome: true };
export const COMPANY_GAIN_RULES: GainRules = { annualExclusion: 0, rate: CGT_INCLUSION_RATE_COMPANY, mainHome: false };

/** The gain or loss after the main home exclusion. */
export function countedGain(d: Disposal, rules: GainRules = PERSON_GAIN_RULES): number {
  const gain = disposalGain(d);
  if (d.kind !== "main_home" || !rules.mainHome) return gain;
  if (gain > 0) return Math.max(0, gain - CGT_PRIMARY_RESIDENCE_EXCLUSION);
  return Math.min(0, gain + CGT_PRIMARY_RESIDENCE_EXCLUSION);
}

function oneYear(taxYear: string, sold: Disposal[], lossBroughtForward: number, rules: GainRules): CapitalGainYear {
  const rows = sold.map((d) => ({ disposal: d, gain: disposalGain(d), counted: countedGain(d, rules) }));
  const total = round2(rows.reduce((s, r) => s + r.counted, 0));
  const annualExclusionUsed = rows.length ? Math.min(Math.abs(total), rules.annualExclusion) : 0;
  const aggregate = total > 0 ? total - annualExclusionUsed : total + annualExclusionUsed;
  const afterLoss = round2(aggregate - lossBroughtForward);
  const netGain = Math.max(0, afterLoss);
  const sum = (ds: Disposal[]) => ({
    proceeds: round2(ds.reduce((s, d) => s + Number(d.proceeds), 0)),
    baseCost: round2(ds.reduce((s, d) => s + Number(d.base_cost) + Number(d.selling_costs ?? 0), 0)),
  });
  return {
    taxYear,
    rows,
    total,
    annualExclusionUsed,
    lossBroughtForward,
    netGain,
    taxableCapitalGain: round2(netGain * rules.rate),
    lossCarriedForward: Math.max(0, -afterLoss),
    local: sum(sold.filter((d) => d.kind !== "crypto")),
    crypto: sum(sold.filter((d) => d.kind === "crypto")),
  };
}

/** The year's figures, with loss carried forward from every earlier year. */
export function capitalGainYear(
  all: Disposal[],
  taxYear: string,
  yearOf: (d: Disposal) => string = disposalTaxYear,
  rules: GainRules = PERSON_GAIN_RULES,
): CapitalGainYear {
  const target = startYearOf(taxYear);
  const byYear = new Map<number, Disposal[]>();
  for (const d of all) {
    const y = startYearOf(yearOf(d));
    if (y > target) continue;
    byYear.set(y, [...(byYear.get(y) ?? []), d]);
  }
  const first = Math.min(target, ...byYear.keys());
  let carried = 0;
  let year = oneYear(label(first), byYear.get(first) ?? [], 0, rules);
  for (let y = first; y <= target; y++) {
    year = oneYear(label(y), byYear.get(y) ?? [], carried, rules);
    carried = year.lossCarriedForward;
  }
  return year;
}

/** What is wrong with the form, in plain words, or null. */
export function disposalError(d: {
  description: string;
  sold_on: string | null;
  acquired_on: string | null;
  proceeds: string;
  base_cost: string;
}): string | null {
  if (!d.description.trim()) return "Say what you sold.";
  if (d.description.trim().length > 80) return "Keep the name to 80 letters or fewer.";
  if (!d.sold_on) return "Add the day you sold it.";
  if (d.acquired_on && d.acquired_on > d.sold_on) return "The day you got it must be before the day you sold it.";
  if (d.proceeds.trim() === "" || !(Number(d.proceeds) >= 0)) return "Add what you sold it for.";
  if (d.base_cost.trim() === "" || !(Number(d.base_cost) >= 0)) return "Add what it cost you.";
  if (Number(d.proceeds) > 9_999_999_999.99 || Number(d.base_cost) > 9_999_999_999.99) return "That amount is too large.";
  return null;
}

const KIND_SHORT: Record<DisposalKind, string> = {
  shares: "Shares", crypto: "Crypto", main_home: "Main home", property: "Property",
  business_asset: "Business item", other: "Other",
};
export const disposalKindShort = (k: DisposalKind) => KIND_SHORT[k];

/** The company year label ("2026/27" = the year ending in 2027) a sale falls in. */
export function companyDisposalYear(yearEndMonth: number, d: Pick<Disposal, "sold_on">): string {
  const [y, m, day] = d.sold_on.slice(0, 10).split("-").map(Number);
  return companyYearFor(yearEndMonth, new Date(y, m - 1, day)).label;
}

/** A company's figures for its financial year (label as the year picker). */
export function companyCapitalGainYear(all: Disposal[], yearEndMonth: number, yearLabel: string): CapitalGainYear {
  return capitalGainYear(all, yearLabel, (d) => companyDisposalYear(yearEndMonth, d), COMPANY_GAIN_RULES);
}

/** The ITR14 pack note for a company's sales, in plain words. */
export function companyCapitalGainsNote(y: CapitalGainYear, rands: (n: number) => string): string {
  const pct = Math.round(CGT_INCLUSION_RATE_COMPANY * 100);
  const loss = y.lossBroughtForward > 0 ? ` The company's unused loss from earlier years (${rands(y.lossBroughtForward)}) comes off first.` : "";
  const carried = y.lossCarriedForward > 0 ? ` ${rands(y.lossCarriedForward)} of loss carries on to next year.` : "";
  return `Declare each sale in the capital gains part of the ITR14 (proceeds and base cost, with the costs of selling in the base cost). A company gets no yearly tax-free amount: ${pct}% of the net profit is added to taxable income, ${rands(y.taxableCapitalGain)} by our sums.${loss}${carried}`;
}

/** The ITR12 pack note for the capital gains part, in plain words. */
export function capitalGainsNote(y: CapitalGainYear, rands: (n: number) => string): string {
  const pct = Math.round(CGT_INCLUSION_RATE_PERSON * 100);
  const loss = y.lossBroughtForward > 0 ? ` Your unused loss from earlier years (${rands(y.lossBroughtForward)}) comes off first.` : "";
  const carried = y.lossCarriedForward > 0 ? ` ${rands(y.lossCarriedForward)} of loss carries on to next year.` : "";
  return `On eFiling, answer Yes to the capital gains question and add each sale: crypto as crypto assets, the rest as local. Base cost here includes the costs of selling. SARS takes off the first ${rands(CGT_ANNUAL_EXCLUSION)} of the year's total itself, then adds ${pct}% of the rest to your taxable income: ${rands(y.taxableCapitalGain)} by our sums.${loss}${carried} Declare a main home sale as your primary residence so the first ${rands(CGT_PRIMARY_RESIDENCE_EXCLUSION)} is left out.`;
}
