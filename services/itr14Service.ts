// ─── ITR14 pack (Phase 2, part 5: C8 and download L3) ─────────────────────────
// Loads the company's records for one financial year and builds the
// worksheet (lib/itr14.ts). PDF via expo-print, CSV via shareCsvFile, both
// shared from the phone like the EMP201 worksheet.
// ─────────────────────────────────────────────────────────────────────────────

import { itr14Csv, itr14HTML, buildItr14, type Itr14Worksheet } from "@/lib/itr14";
import type { CompanyYear } from "@/lib/companyYear";
import { assetService } from "@/services/assetService";
import type { Company } from "@/services/companyService";
import { shareCsvFile } from "@/services/csvExportService";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { payrollService } from "@/services/payrollService";
import { withPayroll } from "@/lib/companyFigures";
import { isEnabled } from "@/lib/featureFlags";
import { ownerLoanService } from "@/services/ownerLoanService";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function loadItr14(userId: string, company: Company, year: CompanyYear): Promise<Itr14Worksheet> {
  const loansOn = isEnabled("phase2_breaks");
  const [income, expenses, assets, payroll, loans, entries] = await Promise.all([
    incomeService.getIncome(userId),
    expenseService.getAllExpenses(userId),
    assetService.list(company.id),
    payrollService.months(company.id),
    loansOn ? ownerLoanService.loans(company.id) : Promise.resolve([]),
    loansOn ? ownerLoanService.entries(company.id) : Promise.resolve({}),
  ]);
  // Saved payroll months stand in for salary and UIF/SDL expenses (lib/companyFigures.ts).
  // Owners' loans (extra 3) fill the loan fields of the balance sheet.
  return buildItr14(company, year, income, withPayroll(expenses, payroll), assets, { loans, entries });
}

const fileBase = (company: Company, year: CompanyYear) =>
  `ITR14_worksheet_${company.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}_${year.endIso}`;

const today = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

export async function shareItr14PDF(w: Itr14Worksheet, company: Company, year: CompanyYear, tt03Note?: string): Promise<void> {
  const html = itr14HTML(w, company, today(), { text: colour.text, textSub: colour.textSub, border: colour.border }, tt03Note);
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: fileBase(company, year), UTI: "com.adobe.pdf" });
}

export async function shareItr14CSV(w: Itr14Worksheet, company: Company, year: CompanyYear): Promise<void> {
  await shareCsvFile(itr14Csv(w, today()), `${fileBase(company, year)}.csv`, "ITR14 worksheet");
}
