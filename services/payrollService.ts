// ─── Payroll returns service (Phase 2, C16) ───────────────────────────────────
// The company's monthly payroll (payroll_months) and when each EMP501 was
// sent (payroll_reconciliations). Tables from migration
// 20261231090000_payroll_returns; row security lets only the company's owner
// read or change them. Downloads: the EMP201 worksheet (L6, via
// services/emp201Service.ts) and the EMP501 summary (PDF or CSV).
// ─────────────────────────────────────────────────────────────────────────────

import {
  emp501Csv,
  emp501HTML,
  emp201Totals,
  etiResetsIn,
  payrollFigures,
  ymIso,
  ymShift,
  type Emp501Kind,
  type Emp501Summary,
  type PayrollFigures,
  type StoredPayrollMonth,
  type YearMonth,
} from "@/lib/payroll";
import {
  certificatesCsv,
  certificatesHTML,
  personKey,
  type CertificateYear,
  type PayrollPerson,
} from "@/lib/staffCertificates";
import { supabase } from "@/lib/supabase";
import { shareCsvFile } from "@/services/csvExportService";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export interface PayrollMonthRow extends StoredPayrollMonth {
  id: string;
  company_id: string;
  pay_lines: number[];
  /** The name on each pay line, same order as pay_lines. Empty before names were kept. */
  pay_line_names: string[];
  gross_pay: number;
  staff_count: number;
  paye_from_payroll: boolean;
  eti_brought_forward: number;
  eti_calculated: number;
  payment_reference: string | null;
}

export interface PayrollReconciliation {
  end_year: number;
  kind: Emp501Kind;
  sent_on: string;
}

const MONEY: (keyof PayrollMonthRow)[] = [
  "gross_pay", "paye", "uif", "sdl", "eti_brought_forward", "eti_calculated", "eti_utilised",
];

/** Postgres numerics arrive as strings: make the money fields numbers. */
function clean(r: any): PayrollMonthRow {
  const out = { ...r } as PayrollMonthRow;
  for (const k of MONEY) (out as any)[k] = Number(r[k]);
  out.amount_paid = r.amount_paid == null ? null : Number(r.amount_paid);
  out.pay_lines = (r.pay_lines ?? []).map(Number);
  out.pay_line_names = (r.pay_line_names ?? []).map((n: unknown) => String(n ?? ""));
  return out;
}

/** ETI carried into `ym` from last month's saved row (0 in March and September). */
export function broughtForwardFrom(ym: YearMonth, previous: PayrollMonthRow | null | undefined): number {
  if (etiResetsIn(ym) || !previous) return 0;
  return Math.max(0, Math.round((previous.eti_brought_forward + previous.eti_calculated - previous.eti_utilised) * 100) / 100);
}

export const payrollService = {
  /** Every saved month for the company, newest first. */
  months: async (companyId: string): Promise<PayrollMonthRow[]> => {
    const { data, error } = await supabase
      .from("payroll_months")
      .select("*")
      .eq("company_id", companyId)
      .order("month", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(clean);
  },

  /** Saves (or replaces) one month's payroll, with its figures as worked out now. */
  saveMonth: async (
    companyId: string,
    ym: YearMonth,
    v: { lines: number[]; names?: string[]; payeOverride: number | null; etiCalculated: number; etiBroughtForward: number },
  ): Promise<{ row: PayrollMonthRow; figures: PayrollFigures }> => {
    const f = payrollFigures(ym, v.lines, v.payeOverride);
    // Keep each name with its amount; lines of 0 are dropped together.
    const kept = v.lines.map((n, i) => ({ n, name: (v.names?.[i] ?? "").trim().replace(/\s+/g, " ").slice(0, 80) })).filter((l) => l.n > 0);
    const t = emp201Totals(ym, f, { calculated: v.etiCalculated, broughtForward: v.etiBroughtForward });
    const { data, error } = await supabase
      .from("payroll_months")
      .upsert(
        {
          company_id: companyId,
          month: ymIso(ym),
          pay_lines: kept.map((l) => l.n),
          pay_line_names: kept.map((l) => l.name),
          gross_pay: f.gross,
          staff_count: f.staff,
          paye: f.paye,
          paye_from_payroll: f.payeFromPayroll,
          uif: f.uif,
          sdl: f.sdl,
          eti_brought_forward: t.etiBroughtForward,
          eti_calculated: t.etiCalculated,
          eti_utilised: t.etiUtilised,
        },
        { onConflict: "company_id,month" },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    // Make sure everyone named has a row for their ID and tax numbers.
    const named = [...new Map(kept.filter((l) => l.name).map((l) => [personKey(l.name), l.name])).values()];
    if (named.length) {
      await supabase
        .from("payroll_people")
        .upsert(named.map((full_name) => ({ company_id: companyId, full_name })), { onConflict: "company_id,name_key", ignoreDuplicates: true });
    }
    return { row: clean(data), figures: f };
  },

  /** The company's staff as named on the payroll, with their ID and tax numbers. */
  people: async (companyId: string): Promise<PayrollPerson[]> => {
    const { data, error } = await supabase
      .from("payroll_people")
      .select("id, full_name, id_number, tax_number")
      .eq("company_id", companyId)
      .order("full_name");
    if (error) throw new Error(error.message);
    return (data ?? []) as PayrollPerson[];
  },

  /** Saves a person's ID and tax numbers, matched by name. */
  savePerson: async (companyId: string, p: PayrollPerson): Promise<void> => {
    const { error } = await supabase.from("payroll_people").upsert(
      {
        company_id: companyId,
        full_name: p.full_name.trim().replace(/\s+/g, " "),
        id_number: p.id_number?.trim() || null,
        tax_number: p.tax_number?.trim() || null,
      },
      { onConflict: "company_id,name_key" },
    );
    if (error) throw new Error(error.message);
  },

  shareCertificatesPDF: async (y: CertificateYear, companyName: string): Promise<void> => {
    const html = certificatesHTML(y, companyName, today(), { text: colour.text, textSub: colour.textSub, border: colour.border });
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `Staff tax certificates ${y.endYear}`, UTI: "com.adobe.pdf" });
  },

  shareCertificatesCSV: async (y: CertificateYear, companyName: string): Promise<void> => {
    await shareCsvFile(certificatesCsv(y, companyName, today()), `MyExpense_staff_certificates_${y.endYear}.csv`, `Staff tax certificates ${y.endYear}`);
  },

  markPaid: async (id: string, p: { amount: number; paidOn: string; reference: string | null }): Promise<void> => {
    const { error } = await supabase
      .from("payroll_months")
      .update({ amount_paid: p.amount, paid_on: p.paidOn, payment_reference: p.reference?.trim() || null })
      .eq("id", id);
    if (error) throw new Error(error.message);
  },

  deleteMonth: async (id: string): Promise<void> => {
    const { error } = await supabase.from("payroll_months").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  reconciliations: async (companyId: string, endYear: number): Promise<PayrollReconciliation[]> => {
    const { data, error } = await supabase
      .from("payroll_reconciliations")
      .select("end_year, kind, sent_on")
      .eq("company_id", companyId)
      .eq("end_year", endYear);
    if (error) throw new Error(error.message);
    return (data ?? []) as PayrollReconciliation[];
  },

  markSent: async (companyId: string, endYear: number, kind: Emp501Kind, sentOn: string): Promise<void> => {
    const { error } = await supabase
      .from("payroll_reconciliations")
      .upsert({ company_id: companyId, end_year: endYear, kind, sent_on: sentOn }, { onConflict: "company_id,end_year,kind" });
    if (error) throw new Error(error.message);
  },

  clearSent: async (companyId: string, endYear: number, kind: Emp501Kind): Promise<void> => {
    const { error } = await supabase
      .from("payroll_reconciliations")
      .delete()
      .eq("company_id", companyId)
      .eq("end_year", endYear)
      .eq("kind", kind);
    if (error) throw new Error(error.message);
  },

  shareEmp501PDF: async (s: Emp501Summary, companyName: string): Promise<void> => {
    const html = emp501HTML(s, companyName, today(), { text: colour.text, textSub: colour.textSub, border: colour.border });
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `EMP501 summary ${s.period.code}`, UTI: "com.adobe.pdf" });
  },

  shareEmp501CSV: async (s: Emp501Summary, companyName: string): Promise<void> => {
    await shareCsvFile(emp501Csv(s, companyName, today()), `MyExpense_EMP501_${s.period.code}.csv`, `EMP501 summary ${s.period.code}`);
  },
};

/** The month before, for ETI brought forward. */
export const previousMonth = (ym: YearMonth) => ymShift(ym, -1);

const today = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
