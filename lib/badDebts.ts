// ─── Bad debts (Phase 2, F12) ─────────────────────────────────────────────────
// A person who works for themselves can claim an invoice that will not be
// paid, but only if they already counted it as income (s11(i), SARS
// Comprehensive Guide to the ITR12, "Bad Debts"). So a bad debt is always
// written off against an income entry already added, and never for more
// than is still open on it. The VAT inside the written-off part is kept on
// the expense, so a VAT vendor's totals leave it out of income tax the same
// way the income left it out (lib/vat.ts incomeExVat).
// Pure functions; unit tested in __tests__/badDebts.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { classifyIncome } from "@/lib/itr12Summary";
import { incomeVat } from "@/lib/vat";

export interface BadDebtIncome {
  id: string;
  amount: number | string;
  vat_amount?: number | string | null;
  description: string | null;
  source: string;
  category: string | null;
  date: string;
  recoupment_vehicle_id?: string | null;
}

export interface WrittenOff {
  bad_debt_income_id: string | null | undefined;
  amount: number | string;
  vat_amount?: number | string | null;
}

export interface BadDebtChoice {
  income: BadDebtIncome;
  /** What was received or invoiced, VAT included. */
  total: number;
  /** Still open: the total less bad debts already written off against it. */
  open: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Name shown for an income entry: its description, or where it came from. */
export function incomeName(i: Pick<BadDebtIncome, "description" | "source">): string {
  return i.description?.trim() || i.source?.trim() || "Income";
}

/** Amount already written off against each income entry (VAT included). */
export function writtenOffByIncome(rows: WrittenOff[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (!r.bad_debt_income_id) continue;
    m.set(r.bad_debt_income_id, round2((m.get(r.bad_debt_income_id) ?? 0) + Number(r.amount)));
  }
  return m;
}

/**
 * Income that can become a bad debt: business income (not salary, interest,
 * rent, dividends or a vehicle sale) with something still open, newest first.
 */
export function badDebtChoices(income: BadDebtIncome[], written: WrittenOff[]): BadDebtChoice[] {
  const off = writtenOffByIncome(written);
  return income
    .filter((i) => classifyIncome(i) === "turnover")
    .map((i) => {
      const total = round2(Number(i.amount));
      return { income: i, total, open: round2(Math.max(0, total - (off.get(i.id) ?? 0))) };
    })
    .filter((c) => c.open > 0)
    .sort((a, b) => b.income.date.localeCompare(a.income.date));
}

/** VAT inside the written-off part, in the same share as on the income. */
export function badDebtVat(income: Pick<BadDebtIncome, "amount" | "vat_amount">, amount: number): number {
  const total = Number(income.amount);
  if (!(total > 0) || !(amount > 0)) return 0;
  return round2((incomeVat(income) * Math.min(amount, total)) / total);
}

/** An error to show, or null when the amount can be written off. */
export function badDebtAmountError(amount: number, choice: BadDebtChoice | null): string | null {
  if (!choice) return "Pick the payment that will not come in.";
  if (!Number.isFinite(amount) || amount <= 0) return "Enter the amount that will not be paid.";
  if (amount > choice.open + 0.004) return "This is more than the income you added. Use an amount up to what is still owed.";
  return null;
}
