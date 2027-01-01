// Phase 2, extra 4: a self-employed person's own asset list. Same rules as
// the company list (lib/assets.ts), with three differences:
// - The year is the personal tax year, 1 March to the end of February.
// - Small business assets (s12E, small business corporations) and special
//   economic zone buildings (s12S, qualifying companies) are for companies
//   only. Everything else applies to a person in business too: low-value
//   items, wear and tear, manufacturing (s12C), commercial buildings
//   (s13quin), renewable energy (s12B) and urban development zone buildings
//   (s13quat).
// - A personal asset may also be used privately: only the work share is
//   claimed, and only that share of a sale counts (s11(e), s8(4)(a)).
//
// An asset added from an expense keeps the expense's id. With phase2_breaks
// on, that expense is left out of the expense totals and the ITR12
// expenditure, and the asset's allowance goes under Capital Allowances, so
// the cost is never claimed twice.
import { assetYear, type AssetClass, type AssetInput, type AssetYear } from "@/lib/assets";
import type { CompanyYear } from "@/lib/companyYear";

/** The personal tax year ends in February. */
export const PERSONAL_YEAR_END_MONTH = 2;

export const PERSONAL_CLASS_ORDER: AssetClass[] = [
  "low_value",
  "other",
  "manufacturing",
  "commercial_building",
  "renewable",
  "udz_building",
];

export interface PersonalAssetInput extends AssetInput {
  /** Work share, 0 to 1. */
  business_use?: number | null;
  expense_id?: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const share = (a: PersonalAssetInput) => Math.min(Math.max(Number(a.business_use ?? 1), 0), 1);

/** One personal asset in one tax year, the work share only. */
export function personalAssetYear(a: PersonalAssetInput, year: CompanyYear): AssetYear {
  const y = assetYear(a, PERSONAL_YEAR_END_MONTH, year);
  const s = share(a);
  return {
    ...y,
    allowance: round2(y.allowance * s),
    recoupment: round2(y.recoupment * s),
    lossOnSale: round2(y.lossOnSale * s),
  };
}

export interface PersonalAssetTotals {
  /** Allowances plus losses on sales: the ITR12 Capital Allowances field. */
  allowances: number;
  /** Counts as income (recoupment). */
  recoupments: number;
  /** What comes off taxable income: allowances less recoupments. */
  net: number;
}

export function personalAssetTotals(assets: PersonalAssetInput[], year: CompanyYear): PersonalAssetTotals {
  let allowances = 0;
  let recoupments = 0;
  for (const a of assets) {
    const y = personalAssetYear(a, year);
    allowances += y.allowance + y.lossOnSale;
    recoupments += y.recoupment;
  }
  return { allowances: round2(allowances), recoupments: round2(recoupments), net: round2(allowances - recoupments) };
}

/** Ids of expenses claimed through an asset instead. */
export function linkedExpenseIds(assets: { expense_id?: string | null }[]): Set<string> {
  return new Set(assets.map((a) => a.expense_id).filter((id): id is string => !!id));
}

/** Expenses without the ones claimed through an asset. */
export function withoutLinked<T extends { id?: string }>(expenses: T[], ids: Set<string>): T[] {
  return ids.size ? expenses.filter((e) => !e.id || !ids.has(e.id)) : expenses;
}

/** Work share typed as a percentage, or an error. */
export function businessUseError(pct: string): string | null {
  const n = Number(pct);
  if (!pct.trim() || !Number.isFinite(n) || n <= 0 || n > 100) return "Enter a work share from 1 to 100%.";
  return null;
}
