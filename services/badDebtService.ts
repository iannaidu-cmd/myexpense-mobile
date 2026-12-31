// Phase 2 (F12): bad debts for a person. Loads the income that can still be
// written off and saves a "Bad debts" expense linked to it
// (expenses.bad_debt_income_id). Rules in lib/badDebts.ts.
import { BAD_DEBTS_CATEGORY, PERSONAL_BUSINESS_CATEGORIES } from "@/constants/categories";
import { allRows } from "@/lib/allRows";
import { badDebtAmountError, badDebtChoices, badDebtVat, incomeName, type BadDebtChoice, type WrittenOff } from "@/lib/badDebts";
import { localISODate } from "@/lib/dateInput";
import { supabase } from "@/lib/supabase";
import { taxYearForDate } from "@/lib/taxRules";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import type { Expense } from "@/types/database";

const CODE = PERSONAL_BUSINESS_CATEGORIES.find((c) => c.label === BAD_DEBTS_CATEGORY)?.code ?? null;

export const badDebtService = {
  /** Bad debts already written off against the person's own income. */
  writtenOff: async (userId: string): Promise<WrittenOff[]> => {
    const { data, error } = await allRows(
      supabase
        .from("expenses")
        .select("bad_debt_income_id, amount, vat_amount")
        .eq("user_id", userId)
        .is("company_id", null)
        .not("bad_debt_income_id", "is", null),
    );
    if (error) throw new Error(error.message);
    return (data ?? []) as WrittenOff[];
  },

  /** Business income with something still open, newest first (all years). */
  choices: async (userId: string): Promise<BadDebtChoice[]> => {
    const [income, written] = await Promise.all([
      incomeService.getIncome(userId),
      badDebtService.writtenOff(userId),
    ]);
    return badDebtChoices(income, written);
  },

  /** Saves the bad debt, dated today, in this tax year. Throws a readable
   *  message if the amount is more than is still open. */
  save: async (userId: string, choice: BadDebtChoice, amount: number): Promise<Expense> => {
    const problem = badDebtAmountError(amount, choice);
    if (problem) throw new Error(problem);
    const today = localISODate(new Date());
    const vat = badDebtVat(choice.income, amount);
    return expenseService.addExpense(userId, {
      vendor: incomeName(choice.income),
      amount: Math.round(amount * 100) / 100,
      category: BAD_DEBTS_CATEGORY,
      itr12_code: CODE,
      tax_year: taxYearForDate(today),
      expense_date: today,
      is_deductible: true,
      vat_amount: vat > 0 ? vat : undefined,
      bad_debt_income_id: choice.income.id,
    });
  },
};
