// ─── ITR14 balance sheet (SARS coverage) ─────────────────────────────────────
// The company's year-end balances in the fields of the ITR14 balance sheet,
// so the whole return can be typed in from MyExpense. Every figure comes from
// the company's annual financial statements; the owner types them in. The
// only values MyExpense fills in itself are the loans between the company
// and its owners (lib/ownerLoans.ts), which it already tracks. The asset
// list's tax value is offered as a hint, never filled in: the financial
// statements can show a different figure.
//
// Source: SARS IT-GEN-04-G01 revision 20, effective 7 Dec 2026, read 1 Jan
// 2027. Micro Business 13.2.12; Small Business 14.2.20. Labels word for word.
// - All fields are compulsory: a field that doesn't apply is 0.
// - Whole rands, no cents.
// - Total assets and Total equity and liabilities are worked out by SARS.
// - A debit balance (assessed loss) in equity is typed as a negative number.
// - The "Other ..." fields on the Small Business form need a description
//   (up to 150 characters) when more than R0.
// - Form choice (section 3): Micro needs total assets of R5 million or less,
//   Small R10 million or less.
// ─────────────────────────────────────────────────────────────────────────────

import type { LoanBalanceLine } from "@/lib/ownerLoans";

export type BsForm = "micro" | "small";
export type BsSide = "asset" | "equity_liability";

export interface BsField {
  key: string;
  label: string;
  side: BsSide;
  /** Heading the field sits under on the form. */
  group: string;
  /** "Other ..." fields that need a description when more than R0. */
  needsDescription?: boolean;
  /** May be negative (equity with an assessed loss). */
  canBeNegative?: boolean;
  /** Where MyExpense can help: "loans" fills in, "assets" shows a hint. */
  from?: "loans" | "assets";
}

export const BS_SOURCE = "SARS guide IT-GEN-04-G01, revision 20";
export const BS_CHECKED = "1 Jan 2027";
export const MICRO_ASSET_LIMIT = 5_000_000;
export const SMALL_ASSET_LIMIT = 10_000_000;
export const DESCRIPTION_MAX = 150;

export const BS_FIELDS: Record<BsForm, BsField[]> = {
  // 13.2.12
  micro: [
    { key: "ppe", label: "Non-current assets - Property, plant and equipment.", side: "asset", group: "Assets", from: "assets" },
    { key: "vehicles", label: "Non-current assets – Vehicles", side: "asset", group: "Assets" },
    { key: "lt_loans_asset", label: "Non-current assets – Long-term loans.", side: "asset", group: "Assets", from: "loans" },
    { key: "inventory", label: "Current assets – Inventory and work in progress (net after provisions)", side: "asset", group: "Assets" },
    { key: "receivables", label: "Current assets – Trade and other receivables (net after provisions)", side: "asset", group: "Assets" },
    { key: "cash", label: "Current assets – Cash and cash equivalents.", side: "asset", group: "Assets" },
    { key: "other_assets", label: "Other assets.", side: "asset", group: "Assets" },
    { key: "equity", label: "Total Equity (Capital and reserves).", side: "equity_liability", group: "Equity and Liabilities", canBeNegative: true },
    { key: "lt_loans_liability", label: "Non-current liabilities – Long-term loans & provisions.", side: "equity_liability", group: "Equity and Liabilities", from: "loans" },
    { key: "payables", label: "Current liabilities - Trade and other payables (including accruals).", side: "equity_liability", group: "Equity and Liabilities" },
    { key: "other_el", label: "Other equity and liabilities.", side: "equity_liability", group: "Equity and Liabilities" },
  ],
  // 14.2.20
  small: [
    { key: "ppe", label: "Property, plant and equipment.", side: "asset", group: "Non-current assets", from: "assets" },
    { key: "vehicles", label: "Vehicles.", side: "asset", group: "Non-current assets" },
    { key: "associates", label: "Investments in associates and joint ventures.", side: "asset", group: "Non-current assets" },
    { key: "lt_loans_ib", label: "Long term loans – interest bearing.", side: "asset", group: "Non-current assets", from: "loans" },
    { key: "lt_loans_if", label: "Long term loans – interest free.", side: "asset", group: "Non-current assets", from: "loans" },
    { key: "other_nca", label: "Other non-current assets.", side: "asset", group: "Non-current assets", needsDescription: true },
    { key: "inventory", label: "Inventory and work in progress (net after provisions).", side: "asset", group: "Current assets" },
    { key: "receivables", label: "Trade and other receivables (excl. debtors) – net after provisions.", side: "asset", group: "Current assets" },
    { key: "debtors", label: "Debtors (excl. trade debtors).", side: "asset", group: "Current assets" },
    { key: "cash", label: "Cash and cash equivalents.", side: "asset", group: "Current assets" },
    { key: "st_investments", label: "Short-term investments.", side: "asset", group: "Current assets" },
    { key: "other_ca", label: "Other current assets.", side: "asset", group: "Current assets", needsDescription: true },
    { key: "ndr", label: "Non-distributable reserves.", side: "equity_liability", group: "Capital and Reserves", canBeNegative: true },
    { key: "other_capital", label: "Other capital and reserves.", side: "equity_liability", group: "Capital and Reserves", canBeNegative: true, needsDescription: true },
    { key: "lt_loan", label: "Long-term loan.", side: "equity_liability", group: "Non-Current Liabilities", from: "loans" },
    { key: "other_ncl", label: "Other non-current liabilities.", side: "equity_liability", group: "Non-Current Liabilities", needsDescription: true },
    { key: "payables", label: "Trade and other payables (including accruals).", side: "equity_liability", group: "Current Liabilities" },
    { key: "overdraft", label: "Overdraft and interest-bearing short-term borrowings.", side: "equity_liability", group: "Current Liabilities" },
    { key: "other_cl", label: "Other current liabilities.", side: "equity_liability", group: "Current Liabilities", needsDescription: true },
  ],
};

/** What the owner saved for one year end: whole rands by field key, and descriptions. */
export interface SavedBalanceSheet {
  values: Record<string, number>;
  descriptions: Record<string, string>;
}

export interface BsLine {
  field: BsField;
  /** Whole rands, or null when not typed yet. */
  value: number | null;
  /** Filled in from the owners' loans (not typed). */
  fromLoans: boolean;
  /** The asset list's tax value, shown as a hint. */
  hint: number | null;
  description: string;
}

export interface BalanceSheet {
  form: BsForm;
  lines: BsLine[];
  totalAssets: number;
  totalEquityAndLiabilities: number;
  /** Assets less equity and liabilities. 0 when it balances. */
  difference: number;
  /** Fields not typed yet (SARS needs every one, 0 if it doesn't apply). */
  missing: BsField[];
  /** "Other ..." fields over R0 without a description. */
  needDescription: BsField[];
  complete: boolean;
}

const whole = (n: number) => Math.round(n);

/** The loan lines from lib/ownerLoans.ts, by balance sheet field key. */
function loanValues(form: BsForm, loans: LoanBalanceLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of loans) {
    const f = BS_FIELDS[form].find((x) => x.from === "loans" && x.label === l.label);
    if (f) out[f.key] = (out[f.key] ?? 0) + l.rands;
  }
  return out;
}

/** The year's balance sheet: typed values, owners' loans filled in, totals. */
export function balanceSheetFor(
  form: BsForm,
  saved: SavedBalanceSheet | null,
  loans: LoanBalanceLine[] = [],
  assetTaxValue: number | null = null,
): BalanceSheet {
  const fromLoans = loanValues(form, loans);
  const lines: BsLine[] = BS_FIELDS[form].map((field) => {
    const typed = saved?.values[field.key];
    const loan = fromLoans[field.key];
    const value = typed != null && Number.isFinite(typed) ? whole(typed) : loan != null ? whole(loan) : null;
    return {
      field,
      value,
      fromLoans: typed == null && loan != null,
      hint: field.from === "assets" && assetTaxValue != null ? whole(assetTaxValue) : null,
      description: saved?.descriptions[field.key]?.trim() ?? "",
    };
  });
  const sum = (side: BsSide) => lines.filter((l) => l.field.side === side).reduce((s, l) => s + (l.value ?? 0), 0);
  const totalAssets = sum("asset");
  const totalEquityAndLiabilities = sum("equity_liability");
  const missing = lines.filter((l) => l.value == null).map((l) => l.field);
  const needDescription = lines.filter((l) => l.field.needsDescription && (l.value ?? 0) > 0 && !l.description).map((l) => l.field);
  const difference = totalAssets - totalEquityAndLiabilities;
  return {
    form,
    lines,
    totalAssets,
    totalEquityAndLiabilities,
    difference,
    missing,
    needDescription,
    complete: missing.length === 0 && needDescription.length === 0 && difference === 0,
  };
}

/** Whether total assets move the company to a bigger ITR14 form (section 3). */
export function assetTestForm(salesForm: "micro" | "small" | "medium_large", totalAssets: number | null): "micro" | "small" | "medium_large" {
  if (totalAssets == null || salesForm === "medium_large") return salesForm;
  if (salesForm === "micro" && totalAssets > MICRO_ASSET_LIMIT) return totalAssets > SMALL_ASSET_LIMIT ? "medium_large" : "small";
  if (salesForm === "small" && totalAssets > SMALL_ASSET_LIMIT) return "medium_large";
  return salesForm;
}

/** A typed amount: whole rands, negative only where the field allows it. */
export function bsValueError(field: BsField, text: string): string | null {
  const t = text.trim();
  if (t === "") return null;
  if (!/^-?\d+$/.test(t)) return "Whole rands, no cents";
  const n = Number(t);
  if (n < 0 && !field.canBeNegative) return "Can't be less than 0";
  if (Math.abs(n) > 999_999_999_999) return "That's too big";
  return null;
}
