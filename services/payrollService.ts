// ─── Payroll returns service (Phase 2, C16) ───────────────────────────────────
// The company's monthly payroll (payroll_months) and when each EMP501 was
// sent (payroll_reconciliations). Tables from migration
// 20261231090000_payroll_returns; row security lets only the company's owner
// read or change them. A sole proprietor with staff (migration
// 20270101200000) has the same rows under their user_id with no company:
// pass { userId } instead of a company id. Each month they save also makes
// one "Staff costs" expense (gross pay plus their UIF share and SDL), so the
// pay reaches their ITR12 like any other business cost. Downloads: the EMP201 worksheet (L6, via
// services/emp201Service.ts) and the EMP501 summary (PDF or CSV).
// ─────────────────────────────────────────────────────────────────────────────

import { cleanParts, employerContributions, type PayLineParts } from "@/lib/payLineParts";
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
import { STAFF_COSTS_CATEGORY } from "@/constants/categories";
import { invalidatePrefix } from "@/lib/queryCache";
import { supabase } from "@/lib/supabase";
import { taxYearForDate } from "@/lib/taxRules";
import { shareCsvFile } from "@/services/csvExportService";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

/** Whose payroll: a company id, or a sole proprietor's own user id. */
export type EmployerKey = string | { userId: string };
const isPerson = (e: EmployerKey): e is { userId: string } => typeof e !== "string";
const ownerCols = (e: EmployerKey) => (isPerson(e) ? { user_id: e.userId } : { company_id: e });
const ownerCol = (e: EmployerKey) => (isPerson(e) ? "user_id" : "company_id");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function scope(q: any, e: EmployerKey): any {
  return isPerson(e) ? q.eq("user_id", e.userId).is("company_id", null) : q.eq("company_id", e);
}

export interface PayrollMonthRow extends StoredPayrollMonth {
  id: string;
  company_id: string | null;
  user_id?: string | null;
  pay_lines: number[];
  /** The name on each pay line, same order as pay_lines. Empty before names were kept. */
  pay_line_names: string[];
  /** Each line's pay details (bonus, benefits, pension...), same order as pay_lines. */
  pay_line_parts: (PayLineParts | null)[];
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
  out.pay_line_parts = Array.isArray(r.pay_line_parts) ? r.pay_line_parts.map(cleanParts) : [];
  return out;
}

/** ETI carried into `ym` from last month's saved row (0 in March and September). */
export function broughtForwardFrom(ym: YearMonth, previous: PayrollMonthRow | null | undefined): number {
  if (etiResetsIn(ym) || !previous) return 0;
  return Math.max(0, Math.round((previous.eti_brought_forward + previous.eti_calculated - previous.eti_utilised) * 100) / 100);
}

export const payrollService = {
  /** Every saved month for the company, newest first. */
  months: async (employer: EmployerKey): Promise<PayrollMonthRow[]> => {
    const { data, error } = await scope(supabase.from("payroll_months").select("*"), employer)
      .order("month", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(clean);
  },

  /** Saves (or replaces) one month's payroll, with its figures as worked out now. */
  saveMonth: async (
    employer: EmployerKey,
    ym: YearMonth,
    v: { lines: number[]; names?: string[]; parts?: (PayLineParts | null)[]; payeOverride: number | null; etiCalculated: number; etiBroughtForward: number },
  ): Promise<{ row: PayrollMonthRow; figures: PayrollFigures }> => {
    const f = payrollFigures(ym, v.lines, v.payeOverride, v.parts ?? []);
    // Keep each name and its pay details with its amount; lines of 0 are dropped together.
    const kept = v.lines
      .map((n, i) => ({ n, name: (v.names?.[i] ?? "").trim().replace(/\s+/g, " ").slice(0, 80), parts: cleanParts(v.parts?.[i]) }))
      .filter((l) => l.n > 0);
    const t = emp201Totals(ym, f, { calculated: v.etiCalculated, broughtForward: v.etiBroughtForward });
    const { data, error } = await supabase
      .from("payroll_months")
      .upsert(
        {
          ...ownerCols(employer),
          month: ymIso(ym),
          pay_lines: kept.map((l) => l.n),
          pay_line_names: kept.map((l) => l.name),
          pay_line_parts: kept.map((l) => l.parts),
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
        { onConflict: `${ownerCol(employer)},month` },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    // Make sure everyone named has a row for their ID and tax numbers.
    const named = [...new Map(kept.filter((l) => l.name).map((l) => [personKey(l.name), l.name])).values()];
    if (named.length) {
      await supabase
        .from("payroll_people")
        .upsert(named.map((full_name) => ({ ...ownerCols(employer), full_name })), { onConflict: `${ownerCol(employer)},name_key`, ignoreDuplicates: true });
    }
    const row = clean(data);
    if (isPerson(employer)) await syncStaffCostExpense(employer.userId, row);
    return { row, figures: f };
  },

  /** The company's staff as named on the payroll, with their ID and tax numbers. */
  people: async (employer: EmployerKey): Promise<PayrollPerson[]> => {
    const { data, error } = await scope(supabase.from("payroll_people").select("id, full_name, id_number, tax_number"), employer)
      .order("full_name");
    if (error) throw new Error(error.message);
    return (data ?? []) as PayrollPerson[];
  },

  /** Saves a person's ID and tax numbers, matched by name. */
  savePerson: async (employer: EmployerKey, p: PayrollPerson): Promise<void> => {
    const { error } = await supabase.from("payroll_people").upsert(
      {
        ...ownerCols(employer),
        full_name: p.full_name.trim().replace(/\s+/g, " "),
        id_number: p.id_number?.trim() || null,
        tax_number: p.tax_number?.trim() || null,
      },
      { onConflict: `${ownerCol(employer)},name_key` },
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
    // A sole proprietor's Staff costs expense for the month goes with it
    // (foreign key, on delete cascade).
    const { error } = await supabase.from("payroll_months").delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidatePrefix("exp:");
  },

  /** A sole proprietor's payroll dates for lib/sarsDates.ts: null when they
   *  have never saved a payroll month, else the EMP201s paid and EMP501s sent
   *  (the same ids as services/companyDatesService.ts). */
  personPayrollDates: async (userId: string): Promise<{ done: string[] } | null> => {
    const key = { userId };
    const [months, sent] = await Promise.all([
      payrollService.months(key),
      scope(supabase.from("payroll_reconciliations").select("end_year, kind"), key).then(
        ({ data }: { data: { end_year: number; kind: string }[] | null }) => data ?? [],
      ),
    ]);
    if (!months.length) return null;
    return {
      done: [
        ...months.filter((m) => m.paid_on).map((m) => `co-emp201-${Number(m.month.slice(0, 4))}-${Number(m.month.slice(5, 7))}`),
        ...sent.map((r: { end_year: number; kind: string }) =>
          r.kind === "interim" ? `co-emp501-interim-${r.end_year - 1}` : `co-emp501-annual-${r.end_year}`,
        ),
      ],
    };
  },

  reconciliations: async (employer: EmployerKey, endYear: number): Promise<PayrollReconciliation[]> => {
    const { data, error } = await scope(supabase.from("payroll_reconciliations").select("end_year, kind, sent_on"), employer)
      .eq("end_year", endYear);
    if (error) throw new Error(error.message);
    return (data ?? []) as PayrollReconciliation[];
  },

  markSent: async (employer: EmployerKey, endYear: number, kind: Emp501Kind, sentOn: string): Promise<void> => {
    const { error } = await supabase
      .from("payroll_reconciliations")
      .upsert({ ...ownerCols(employer), end_year: endYear, kind, sent_on: sentOn }, { onConflict: `${ownerCol(employer)},end_year,kind` });
    if (error) throw new Error(error.message);
  },

  clearSent: async (employer: EmployerKey, endYear: number, kind: Emp501Kind): Promise<void> => {
    const { error } = await scope(supabase.from("payroll_reconciliations").delete(), employer)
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

/** The sole proprietor's cost for a saved month: gross pay, any medical aid
 *  or pension they pay for staff, plus their half of the UIF and the SDL.
 *  Salaries are paid by month end, so it's dated the month's last day. */
export function staffCostFor(row: { month: string; gross_pay: number; uif: number; sdl: number; pay_line_parts?: (PayLineParts | null)[] | null }) {
  const y = Number(row.month.slice(0, 4));
  const m = Number(row.month.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const levies = Math.round((row.uif / 2 + row.sdl) * 100) / 100;
  const contributions = Math.round((row.pay_line_parts ?? []).reduce((s, p) => s + employerContributions(p), 0) * 100) / 100;
  const amount = Math.round((row.gross_pay + contributions + levies) * 100) / 100;
  const name = `${MONTH_NAMES[m - 1]} ${y}`;
  return {
    expense_date: last,
    tax_year: taxYearForDate(last),
    amount,
    vendor: `Payroll for ${name}`,
    notes: `Made from your ${name} payroll: gross pay R${row.gross_pay.toFixed(2)}${contributions > 0 ? `, medical aid and pension you pay for staff R${contributions.toFixed(2)}` : ""}, your UIF share and SDL R${levies.toFixed(2)}. Change it on the payroll screen.`,
  };
}

/** Keeps the one Staff costs expense for a sole proprietor's payroll month. */
async function syncStaffCostExpense(userId: string, row: PayrollMonthRow): Promise<void> {
  const c = staffCostFor(row);
  const fields = { ...c, category: STAFF_COSTS_CATEGORY, is_deductible: true, currency: "ZAR", vat_amount: null };
  const { data: existing, error: readError } = await supabase.from("expenses").select("id").eq("payroll_month_id", row.id).maybeSingle();
  if (readError) throw new Error(readError.message);
  const { error } = existing
    ? await supabase.from("expenses").update(fields).eq("id", existing.id)
    : await supabase.from("expenses").insert({ ...fields, user_id: userId, company_id: null, payroll_month_id: row.id });
  if (error) throw new Error(error.message);
  invalidatePrefix("exp:");
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month before, for ETI brought forward. */
export const previousMonth = (ym: YearMonth) => ymShift(ym, -1);

const today = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
