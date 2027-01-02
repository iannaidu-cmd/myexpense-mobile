// Phase 2, extra 2: rental property for a person (never a company). Properties
// live in rental_properties; rent is income ("Rental Income") and costs are
// expenses ("Rental property"), each linked by rental_property_id. Rules and
// the ITR12 layout are in lib/rental.ts.
import { RENTAL_CATEGORY } from "@/constants/categories";
import { allRows } from "@/lib/allRows";
import { invalidatePrefix } from "@/lib/queryCache";
import { buildRental, propertyNameError, RENTAL_INCOME_SOURCE, type RentalField, type RentalProperty, type RentalSection } from "@/lib/rental";
import { supabase } from "@/lib/supabase";
import { taxYearForDate } from "@/lib/taxRules";
import { expenseService } from "@/services/expenseService";
import { incomeService, type IncomeEntry } from "@/services/incomeService";
import type { Expense } from "@/types/database";

export interface RentalPropertyRow extends RentalProperty {
  created_at: string;
}

export interface RentalYear {
  properties: RentalPropertyRow[];
  sections: RentalSection[];
  rent: IncomeEntry[];
  costs: Expense[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const rentalService = {
  list: async (userId: string): Promise<RentalPropertyRow[]> => {
    const { data, error } = await allRows(
      supabase.from("rental_properties").select("id, name, created_at").eq("user_id", userId).order("created_at", { ascending: true }),
    );
    if (error) throw new Error(error.message);
    return (data ?? []) as RentalPropertyRow[];
  },

  create: async (userId: string, name: string): Promise<RentalPropertyRow> => {
    const existing = await rentalService.list(userId);
    const problem = propertyNameError(name, existing);
    if (problem) throw new Error(problem);
    const { data, error } = await supabase
      .from("rental_properties")
      .insert({ user_id: userId, name: name.trim() })
      .select("id, name, created_at")
      .single();
    if (error) throw new Error(error.message);
    return data as RentalPropertyRow;
  },

  rename: async (userId: string, id: string, name: string): Promise<void> => {
    const existing = await rentalService.list(userId);
    const problem = propertyNameError(name, existing, id);
    if (problem) throw new Error(problem);
    const { error } = await supabase.from("rental_properties").update({ name: name.trim() }).eq("id", id);
    if (error) throw new Error(error.message);
  },

  /** Deletes the property only. Its rent and costs stay, under
   *  "Rent not linked to a property" (the links are set to null). */
  remove: async (id: string): Promise<void> => {
    const { error } = await supabase.from("rental_properties").delete().eq("id", id);
    if (error) throw new Error(error.message);
    // Cached income and expense lists still hold the old link.
    invalidatePrefix("inc:");
    invalidatePrefix("exp:");
  },

  /** Everything for the rental screens and the ITR12 pack, for one year.
   *  Only the person's own records: rent and costs are never company rows. */
  year: async (userId: string, taxYear: string): Promise<RentalYear> => {
    const [properties, income, expenses] = await Promise.all([
      rentalService.list(userId),
      incomeService.getIncome(userId, taxYear),
      expenseService.getExpenses(userId, taxYear),
    ]);
    const rent = income.filter((i) => !!i.rental_property_id || /Rental Income/i.test(i.source ?? ""));
    const costs = expenses.filter((e) => e.category === RENTAL_CATEGORY);
    return { properties, sections: buildRental(properties, rent, costs), rent, costs };
  },

  addRent: async (userId: string, propertyId: string, amount: number, date: string, note?: string): Promise<IncomeEntry> =>
    incomeService.addIncome(userId, {
      amount: round2(amount),
      source: RENTAL_INCOME_SOURCE,
      description: note?.trim() || undefined,
      date,
      tax_year: taxYearForDate(date),
      vat_amount: 0,
      rental_property_id: propertyId,
    }),

  /** No VAT is claimed: rent from a home is VAT-exempt, so its costs carry
   *  no input VAT to claim back. */
  addCost: async (
    userId: string,
    propertyId: string,
    propertyName: string,
    field: RentalField,
    amount: number,
    date: string,
    what?: string,
  ): Promise<Expense> =>
    expenseService.addExpense(userId, {
      vendor: what?.trim() || propertyName,
      amount: round2(amount),
      category: RENTAL_CATEGORY,
      itr12_code: null,
      tax_year: taxYearForDate(date),
      expense_date: date,
      is_deductible: true,
      notes: what?.trim() || undefined,
      sars_field: field,
      rental_property_id: propertyId,
    }),
};
