// ─── Employee tax pack: loading and downloads (Phase 2, B8 / L2) ──────────────
// Gathers lib/employeeTaxPack.ts EmployeeTaxPack from the same places the
// screens use (IRP5s, travel claim, estimate, deductions, side income), and
// shares it as a PDF (expo-print, as the ITR12 export does) or a CSV
// (shareCsvFile from the CSV export).
// ─────────────────────────────────────────────────────────────────────────────

import { medicalSchemeFeesCredit } from "@/lib/itr12Summary";
import {
  employeeTaxPackCSV,
  employeeTaxPackHTML,
  packTotals,
  type EmployeeTaxPack,
} from "@/lib/employeeTaxPack";
import { shareCsvFile } from "@/services/csvExportService";
import { expenseService } from "@/services/expenseService";
import { irp5Service } from "@/services/irp5Service";
import { logbookExportService } from "@/services/logbookExportService";
import { profileService } from "@/services/profileService";
import { taxLiabilityService } from "@/services/taxLiabilityService";
import { loadTravelClaim, sideIncomeTotals } from "@/services/travelClaimService";
import { colour } from "@/tokens";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export async function loadEmployeeTaxPack(userId: string, taxYear: string): Promise<EmployeeTaxPack> {
  const [profile, irp5Rows, expenses, totals, travel, refreshed] = await Promise.all([
    profileService.getProfile(userId),
    irp5Service.list(userId),
    expenseService.getExpenses(userId, taxYear),
    expenseService.getTotals(userId, taxYear, false),
    loadTravelClaim(userId, taxYear).catch(() => null),
    // Worked out again so the pack matches Home. Null: no estimate saved yet.
    taxLiabilityService.refreshEstimate(userId, taxYear).catch(() => null),
  ]);
  const irp5s = irp5Rows
    .filter((r) => r.tax_year === taxYear)
    .map((r) => ({
      employer: r.employer_name,
      gross: r.gross_income,
      paye: r.paye,
      pension: r.pension,
      allowanceCode: r.travel_allowance_code,
      allowance: r.travel_allowance,
      other: r.other_taxable ?? 0,
      car: r.car_benefit ?? 0,
    }));
  const t = packTotals(irp5s);
  const estimate = refreshed?.estimate ?? null;
  const sideIncome = profile?.has_side_income
    ? await sideIncomeTotals(userId, taxYear).catch(() => null)
    : null;
  return {
    taxYear,
    name: profile?.full_name ?? null,
    taxNumber: profile?.tax_number ?? null,
    irp5s,
    totalPay: t.totalPay,
    totalPaye: t.totalPaye,
    allowances: t.allowances,
    travel,
    deductions: {
      retirementFromWork: t.retirementFromWork,
      ownRA: Number(estimate?.retirement_annuity_contributions ?? 0),
      medicalCredit: medicalSchemeFeesCredit(
        expenses,
        profile?.medical_aid_monthly,
        profile?.medical_aid_dependants ?? 0,
        taxYear,
      ),
      homeOffice: totals.homeOfficeDeductions ?? 0,
      donations: Number(estimate?.donations_ytd ?? 0),
      foreignExempt: refreshed?.foreignExempt ?? 0,
    },
    sideIncome,
    estimate: estimate ? Number(estimate.final_liability) : null,
  };
}

const fileYear = (taxYear: string) => taxYear.replace("/", "-");

/** The PDF, with the travel logbook on the pages after the pack when they
 *  claim travel and have logged trips. */
export async function shareEmployeeTaxPackPDF(userId: string, pack: EmployeeTaxPack): Promise<void> {
  const generatedOn = new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
  const logbook = pack.travel ? await logbookExportService.logbookPart(userId, pack.taxYear).catch(() => null) : null;
  let html = employeeTaxPackHTML(
    pack,
    { text: colour.text, textSub: colour.textSub, border: colour.border, primary: colour.primary },
    generatedOn,
  );
  if (logbook) {
    html = html
      .replace("</style>", `${logbook.css}</style>`)
      .replace("</body>", `<div style="page-break-before: always">${logbook.body}</div></body>`);
  }
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    dialogTitle: `MyExpense tax pack ${pack.taxYear}`,
    UTI: "com.adobe.pdf",
  });
}

export async function shareEmployeeTaxPackCSV(pack: EmployeeTaxPack): Promise<void> {
  await shareCsvFile(
    employeeTaxPackCSV(pack),
    `MyExpense_Tax_Pack_${fileYear(pack.taxYear)}.csv`,
    `MyExpense tax pack ${pack.taxYear}`,
  );
}
