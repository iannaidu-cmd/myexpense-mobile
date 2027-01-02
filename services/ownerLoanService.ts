// Phase 2, extra 3: loans between a company and its owners. Tables from
// migration 20270101140000_owner_loans; row security lets only the company's
// owner read or change them. Rules in lib/ownerLoans.ts.
import { supabase } from "@/lib/supabase";
import type { LoanDirection, LoanEntry, LoanReason, OwnerLoan } from "@/lib/ownerLoans";

export interface OwnerLoanRow extends OwnerLoan {
  company_id: string;
  created_at: string;
}

export interface LoanEntryRow extends LoanEntry {
  id: string;
  loan_id: string;
  note: string | null;
}

const num = <T extends Record<string, any>>(r: T, keys: (keyof T)[]): T => {
  const out = { ...r };
  for (const k of keys) (out as any)[k] = Number(r[k]);
  return out;
};

export const ownerLoanService = {
  loans: async (companyId: string): Promise<OwnerLoanRow[]> => {
    const { data, error } = await supabase
      .from("owner_loans")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => num(r as OwnerLoanRow, ["interest_rate"]));
  },

  /** Every entry for the company's loans, grouped by loan. */
  entries: async (companyId: string): Promise<Record<string, LoanEntryRow[]>> => {
    const { data, error } = await supabase
      .from("owner_loan_entries")
      .select("id, loan_id, on_date, amount, note")
      .eq("company_id", companyId)
      .order("on_date", { ascending: true });
    if (error) throw new Error(error.message);
    const out: Record<string, LoanEntryRow[]> = {};
    for (const r of data ?? []) {
      const e = num(r as LoanEntryRow, ["amount"]);
      (out[e.loan_id] ??= []).push(e);
    }
    return out;
  },

  addLoan: async (
    companyId: string,
    l: { personName: string; direction: LoanDirection; reason: LoanReason | null; resident: boolean; interestRate: number },
  ): Promise<OwnerLoanRow> => {
    const { data, error } = await supabase
      .from("owner_loans")
      .insert({
        company_id: companyId,
        person_name: l.personName.trim(),
        direction: l.direction,
        reason: l.direction === "company_lent" ? l.reason : null,
        resident: l.resident,
        interest_rate: l.interestRate,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return num(data as OwnerLoanRow, ["interest_rate"]);
  },

  updateLoan: async (
    id: string,
    patch: Partial<Pick<OwnerLoan, "person_name" | "reason" | "resident" | "interest_rate">>,
  ): Promise<void> => {
    const { error } = await supabase.from("owner_loans").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
  },

  /** Deletes the loan and its entries. */
  removeLoan: async (id: string): Promise<void> => {
    const { error } = await supabase.from("owner_loans").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  addEntry: async (companyId: string, loanId: string, onDate: string, amount: number, note?: string): Promise<void> => {
    const { error } = await supabase.from("owner_loan_entries").insert({
      company_id: companyId,
      loan_id: loanId,
      on_date: onDate,
      amount: Math.round(amount * 100) / 100,
      note: note?.trim() || null,
    });
    if (error) throw new Error(error.message);
  },

  removeEntry: async (id: string): Promise<void> => {
    const { error } = await supabase.from("owner_loan_entries").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};
