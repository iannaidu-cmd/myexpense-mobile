// ─── IRP5 certificates (Phase 2) ──────────────────────────────────────────────
// Table public.irp5_certificates, one row per certificate. Used only in builds
// with the phase2_employee flag; live builds keep IRP5s on the phone
// (stores/irp5Store.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";

export interface IRP5Row {
  id: string;
  user_id: string;
  tax_year: string;
  employer_name: string;
  certificate_ref: string | null;
  gross_income: number;
  paye: number;
  uif: number;
  pension: number;
  travel_allowance_code: "3701" | "3702" | "3703" | null;
  travel_allowance: number;
  /** Bonus, commission, other allowances and benefits (Phase 2). */
  other_taxable?: number;
  /** Company car benefit, code 3802 (Phase 2). */
  car_benefit?: number;
  income_id: string | null;
  created_at: string;
}

export type NewIRP5Row = Omit<IRP5Row, "id" | "user_id" | "created_at">;

const num = (v: unknown) => Number(v ?? 0);

function clean(r: any): IRP5Row {
  return {
    ...r,
    gross_income: num(r.gross_income),
    paye: num(r.paye),
    uif: num(r.uif),
    pension: num(r.pension),
    travel_allowance: num(r.travel_allowance),
    other_taxable: num(r.other_taxable),
    car_benefit: num(r.car_benefit),
  };
}

export const irp5Service = {
  list: async (userId: string): Promise<IRP5Row[]> => {
    const { data, error } = await supabase
      .from("irp5_certificates")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map(clean);
  },

  insert: async (userId: string, row: NewIRP5Row): Promise<IRP5Row> => {
    const { data, error } = await supabase
      .from("irp5_certificates")
      .insert({ ...row, user_id: userId })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return clean(data);
  },

  insertMany: async (userId: string, rows: NewIRP5Row[]): Promise<IRP5Row[]> => {
    if (rows.length === 0) return [];
    const { data, error } = await supabase
      .from("irp5_certificates")
      .insert(rows.map((r) => ({ ...r, user_id: userId })))
      .select();
    if (error) throw new Error(error.message);
    return (data ?? []).map(clean);
  },

  update: async (userId: string, id: string, updates: Partial<NewIRP5Row>): Promise<void> => {
    const { error } = await supabase
      .from("irp5_certificates")
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  },

  remove: async (userId: string, id: string): Promise<void> => {
    const { error } = await supabase.from("irp5_certificates").delete().eq("id", id).eq("user_id", userId);
    if (error) throw new Error(error.message);
  },
};
