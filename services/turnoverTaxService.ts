// ─── Turnover tax for a person (Phase 2, F3 and download L4) ─────────────────
// The year's sales, turnover tax and TT02 payments for someone registered for
// turnover tax in their own name. Payments are saved in provisional_payments
// with no company (company_id null); row security lets a person read and
// change only their own. The TT03 worksheet is shared from the phone like the
// ITR14 pack (services/itr14Service.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { classifyIncome } from "@/lib/itr12Summary";
import { supabase } from "@/lib/supabase";
import { buildTt03, onTurnoverTaxFor, taxYearEndYear, tt03Csv, tt03HTML, turnoverYear, type Tt03Worksheet, type TurnoverYear } from "@/lib/tt03";
import { salesSummary } from "@/lib/turnoverPersonal";
import { capitalGainService } from "@/services/capitalGainService";
import { colour } from "@/tokens";
import type { ProvisionalPayment } from "@/services/companyTaxService";
import { shareCsvFile } from "@/services/csvExportService";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export interface PersonalTurnover {
  registeredOn: string | null;
  onTurnoverTax: boolean;
  year: TurnoverYear;
  payments: ProvisionalPayment[];
  worksheet: Tt03Worksheet;
}

const today = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

export const turnoverTaxService = {
  payments: async (userId: string, taxYear: string): Promise<ProvisionalPayment[]> => {
    const { data, error } = await supabase
      .from("provisional_payments")
      .select("id, company_id, year_end_year, period, amount, paid_on, payment_reference")
      .eq("user_id", userId)
      .is("company_id", null)
      .eq("year_end_year", taxYearEndYear(taxYear))
      .order("period");
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({ ...(r as ProvisionalPayment), amount: Number((r as ProvisionalPayment).amount) }));
  },

  /** Saves (or replaces) one TT02 payment for the tax year. */
  markPaid: async (
    userId: string,
    taxYear: string,
    p: { period: 1 | 2; amount: number; paidOn: string; reference: string | null },
  ): Promise<void> => {
    const { error } = await supabase.from("provisional_payments").upsert(
      {
        user_id: userId,
        company_id: null,
        year_end_year: taxYearEndYear(taxYear),
        period: p.period,
        amount: p.amount,
        paid_on: p.paidOn,
        payment_reference: p.reference?.trim() || null,
      },
      { onConflict: "user_id,company_id,year_end_year,period" },
    );
    if (error) throw new Error(error.message);
  },

  /** Everything the tax summary, Home and the download need for the year. */
  load: async (userId: string, taxYear: string): Promise<PersonalTurnover> => {
    const [profile, rows, payments, capital] = await Promise.all([
      profileService.getProfile(userId),
      incomeService.getIncome(userId, taxYear),
      turnoverTaxService.payments(userId, taxYear),
      capitalGainService.personalTurnoverCapital(userId, taxYear).catch(() => 0),
    ]);
    const registeredOn = profile?.turnover_tax_registered_on ?? null;
    // Business items sold: 50% of the price joins the turnover on a turnover
    // tax year only (Things you sold; left out of capital gains that year).
    const onTurnover = onTurnoverTaxFor(registeredOn, taxYear);
    const year = turnoverYear(taxYear, salesSummary(rows), payments, onTurnover ? capital : 0);
    const answers = (profile?.turnover_tax_answers ?? {}) as Record<string, boolean | null>;
    const otherTaxableIncome = rows.some((r) => {
      const kind = classifyIncome(r);
      return (kind === "employment" || kind === "otherSection") && Number(r.amount) > 0;
    });
    return {
      registeredOn,
      onTurnoverTax: onTurnoverTaxFor(registeredOn, taxYear),
      year,
      payments,
      worksheet: buildTt03({
        year,
        name: profile?.full_name ?? null,
        taxNumber: profile?.tax_number ?? null,
        inPartnership: answers.in_partnership === true,
        otherTaxableIncome,
      }),
    };
  },

  sharePDF: async (w: Tt03Worksheet, taxYear: string): Promise<void> => {
    const html = tt03HTML(w, today(), { text: colour.text, textSub: colour.textSub, border: colour.border });
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: fileBase(taxYear), UTI: "com.adobe.pdf" });
  },

  shareCSV: async (w: Tt03Worksheet, taxYear: string): Promise<void> => {
    await shareCsvFile(tt03Csv(w, today()), `${fileBase(taxYear)}.csv`, "TT03 worksheet");
  },
};

const fileBase = (taxYear: string) => `TT03_worksheet_${taxYear.replace("/", "-")}`;
