// ─── Company SARS dates input (Phase 2, C15) ──────────────────────────────────
// What lib/sarsDates.ts needs to list a company's dates, loaded once so that
// company Home (next date card and reminders) and the SARS dates screen
// always show the same list:
// - payroll dates when the company has staff, or has saved any payroll month
//   (a one-person company can pay its director a salary);
// - unpaid dividends tax;
// - EMP201s marked as paid and EMP501s marked as sent drop off the list.
// ─────────────────────────────────────────────────────────────────────────────

import type { CompanyDatesInput } from "@/lib/sarsDates";
import type { Company } from "@/services/companyService";
import { companyTaxService } from "@/services/companyTaxService";
import { payrollService } from "@/services/payrollService";
import { supabase } from "@/lib/supabase";

export async function companyDatesInput(company: Company): Promise<CompanyDatesInput> {
  const [dividends, months, sent] = await Promise.all([
    companyTaxService.dividends(company.id).catch(() => []),
    payrollService.months(company.id).catch(() => []),
    supabase
      .from("payroll_reconciliations")
      .select("end_year, kind")
      .eq("company_id", company.id)
      .then(({ data }) => (data ?? []) as { end_year: number; kind: string }[], () => []),
  ]);
  const done = [
    ...months
      .filter((m) => m.paid_on)
      .map((m) => `co-emp201-${Number(m.month.slice(0, 4))}-${Number(m.month.slice(5, 7))}`),
    // Interim ids carry the year it's due in (October), annual ids the year
    // the PAYE year ends in (lib/sarsDates.ts emp501Dates).
    ...sent.map((r) => (r.kind === "interim" ? `co-emp501-interim-${r.end_year - 1}` : `co-emp501-annual-${r.end_year}`)),
  ];
  return {
    yearEndMonth: company.year_end_month,
    hasPayroll: (!!company.staff_band && company.staff_band !== "just_me") || months.length > 0,
    vatCategory: company.vat_number ? company.vat_category : null,
    dividendsTax: dividends
      .filter((d) => d.tax_amount > 0 && !d.tax_paid_on)
      .map((d) => ({ id: d.id, due: new Date(`${d.tax_due_on}T00:00:00`), detail: `On the dividend paid to ${d.recipient_name}` })),
    turnoverTax: company.turnover_tax_registered,
    done,
  };
}

/** The input without anything loaded, for a first paint or when offline. */
export function companyDatesInputNow(company: Company): CompanyDatesInput {
  return {
    yearEndMonth: company.year_end_month,
    hasPayroll: !!company.staff_band && company.staff_band !== "just_me",
    vatCategory: company.vat_number ? company.vat_category : null,
    turnoverTax: company.turnover_tax_registered,
  };
}
