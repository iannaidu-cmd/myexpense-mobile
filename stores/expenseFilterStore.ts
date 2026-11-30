// The filters shown on Expense history. Set from the Filter & sort screen
// and from Category breakdown ("See these expenses"). Not persisted: the
// list opens unfiltered after the app restarts.

import { create } from "zustand";
import type { ExpenseFilters } from "@/lib/expenseFilters";
import { localISODate } from "@/lib/dateInput";

function defaultCustomRange() {
  const now = new Date();
  return {
    start: localISODate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    end: localISODate(now),
  };
}

export const DEFAULT_EXPENSE_FILTERS: ExpenseFilters = {
  sortBy: "date_desc",
  dateKey: "all",
  customRange: defaultCustomRange(),
  category: null,
  deductible: "all",
};

interface ExpenseFilterStore {
  filters: ExpenseFilters;
  setFilters: (f: Partial<ExpenseFilters>) => void;
  reset: () => void;
}

export const useExpenseFilterStore = create<ExpenseFilterStore>((set) => ({
  filters: DEFAULT_EXPENSE_FILTERS,
  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),
  reset: () => set({ filters: { ...DEFAULT_EXPENSE_FILTERS, customRange: defaultCustomRange() } }),
}));
