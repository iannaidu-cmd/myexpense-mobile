// ─── CSV Export Service ───────────────────────────────────────────────────────
// Generates a CSV file for expenses compatible with Excel and Google Sheets,
// saves it to the device filesystem, then shares it via the native share sheet.
// ─────────────────────────────────────────────────────────────────────────────

import { deductibleBase, expenseService, type HomeOfficeSetupClaim } from "@/services/expenseService";
import { profileService } from "@/services/profileService";
import { canonicalCategory, itr12FieldFor, maskCardNumbers } from "@/lib/itr12Summary";
import { withLogbookShare, type VehicleLogbook } from "@/lib/vehicleClaim";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { rangeLabel, taxYearsInRange, type DateRange } from "@/lib/vatPeriod";
import type { Expense } from "@/types/database";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Escape a CSV field: wrap in quotes and escape inner quotes */
function csvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// Same field rules as the PDF (lib/itr12Summary.ts): old category names are
// mapped, retirement annuity has its own section, vehicle wear and tear is
// Depreciation.
function itr12Field(e: Pick<Expense, "category" | "is_deductible" | "wear_and_tear_vehicle_id">): string {
  if (!e.is_deductible) return "—";
  if (canonicalCategory(e.category) === "Retirement Annuity") return "Retirement annuity contributions (4006)";
  return itr12FieldFor(e) ?? "—";
}

// ─── Core CSV generation ──────────────────────────────────────────────────────

// `vatRegistered` mirrors the same rule as expenseService.getTotals: a
// registered VAT vendor claims input VAT back separately via VAT201, so
// their income-tax-deductible amount for ITR12 excludes vat_amount.
// `homeOfficeSetup` is the Home Office amount from the setup screen (annual
// rent x floor %). It isn't a logged expense, so it gets its own row.
export function generateCSV(
  expenses: Expense[],
  vatRegistered = false,
  homeOfficeSetup?: HomeOfficeSetupClaim & { taxYear: string },
  /** Vehicle running costs claim this logbook share (lib/vehicleClaim.ts). */
  logbook?: VehicleLogbook,
): string {
  // BOM for Excel to auto-detect UTF-8
  const BOM = "﻿";

  const HEADER = [
    "Date",
    "Vendor",
    "Category",
    "ITR12 Field (eFiling)",
    "Amount (ZAR)",
    "VAT Amount (ZAR)",
    "Deductible Amount for ITR12 (ZAR)",
    "Deductible (Y/N)",
    "Notes",
    "Receipt Attached",
    "Tax Year",
  ].join(",");

  const rows = expenses
    .sort(
      (a, b) =>
        new Date(b.expense_date).getTime() - new Date(a.expense_date).getTime(),
    )
    .map((e) => {
      const claimed = logbook ? withLogbookShare(e, logbook) : e;
      const deductibleAmount = e.is_deductible ? deductibleBase(claimed, vatRegistered) : 0;
      return [
        csvField(e.expense_date),
        csvField(maskCardNumbers(e.vendor)),
        csvField(canonicalCategory(e.category)),
        csvField(itr12Field(e)),
        csvField(Number(e.amount).toFixed(2)),
        csvField(e.vat_amount != null ? Number(e.vat_amount).toFixed(2) : ""),
        csvField(deductibleAmount.toFixed(2)),
        csvField(e.is_deductible ? "Y" : "N"),
        csvField(e.notes),
        csvField(e.receipt_url ? "Y" : "N"),
        csvField(e.tax_year),
      ].join(",");
    });

  const setupRow =
    homeOfficeSetup && homeOfficeSetup.amount > 0
      ? [
          csvField(""),
          csvField(homeOfficeSetup.description ?? "Home office setup"),
          csvField("Home Office"),
          csvField("Rental Paid"),
          csvField(homeOfficeSetup.amount.toFixed(2)),
          csvField(""),
          csvField(homeOfficeSetup.amount.toFixed(2)),
          csvField("Y"),
          csvField("From your home office setup, not a logged expense"),
          csvField("N"),
          csvField(homeOfficeSetup.taxYear),
        ].join(",")
      : null;

  return BOM + [HEADER, ...(setupRow ? [setupRow] : []), ...rows].join("\r\n");
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface CSVExportOptions {
  userId: string;
  taxYear: string;
  includePersonal?: boolean;
}

export async function exportExpensesCSV(opts: CSVExportOptions): Promise<void> {
  const { userId, taxYear, includePersonal = false } = opts;

  const [allExpenses, profile, setupClaim, logbook] = await Promise.all([
    expenseService.getExpenses(userId, taxYear),
    profileService.getProfile(userId),
    expenseService.getHomeOfficeSetupClaim(userId, taxYear),
    loadVehicleLogbook(userId, taxYear),
  ]);
  const expenses = includePersonal
    ? allExpenses
    : allExpenses.filter((e) => e.is_deductible);

  const csv = generateCSV(expenses, profile?.vat_registered ?? false, { ...setupClaim, taxYear }, logbook);

  const fileName = `MyExpense_ITR12_${taxYear.replace("/", "-")}_${Date.now()}.csv`;
  const file = new File(Paths.cache, fileName);
  file.write(csv, { encoding: "utf8" });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error(
      "Sharing is not available on this device. Please use a physical device.",
    );
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: "text/csv",
    dialogTitle: `MyExpense expenses ${taxYear}`,
    UTI: "public.comma-separated-values-text",
  });
}

// ─── Spreadsheet by category, for any dates ──────────────────────────────────
// Every expense in the range, grouped by category (A to Z) with a subtotal
// under each category and a grand total, so it can be checked, edited and
// merged with other records. Same columns as the ITR12 CSV.

export function generateCategoryCSV(
  expenses: Expense[],
  vatRegistered: boolean,
  /** Vehicle logbook per tax year (lib/vehicleClaim.ts). */
  logbooks: Record<string, VehicleLogbook>,
  title: string[],
): string {
  const BOM = "﻿";
  const HEADER = [
    "Date", "Vendor", "Category", "ITR12 Field (eFiling)", "Amount (ZAR)", "VAT Amount (ZAR)",
    "Deductible Amount for ITR12 (ZAR)", "Deductible (Y/N)", "Notes", "Receipt Attached", "Tax Year",
  ].join(",");

  const groups = new Map<string, Expense[]>();
  for (const e of expenses) {
    const cat = canonicalCategory(e.category);
    groups.set(cat, [...(groups.get(cat) ?? []), e]);
  }

  const lines: string[] = [...title.map(csvField), "", HEADER];
  let totalAmount = 0, totalVat = 0, totalDeductible = 0;
  for (const cat of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
    const rows = groups.get(cat)!.sort((a, b) => a.expense_date.localeCompare(b.expense_date));
    let amount = 0, vat = 0, deductible = 0;
    for (const e of rows) {
      const logbook = logbooks[e.tax_year];
      const claimed = logbook ? withLogbookShare(e, logbook) : e;
      const deductibleAmount = e.is_deductible ? deductibleBase(claimed, vatRegistered) : 0;
      amount += Number(e.amount);
      vat += Number(e.vat_amount ?? 0);
      deductible += deductibleAmount;
      lines.push([
        csvField(e.expense_date),
        csvField(maskCardNumbers(e.vendor)),
        csvField(cat),
        csvField(itr12Field(e)),
        csvField(Number(e.amount).toFixed(2)),
        csvField(e.vat_amount != null ? Number(e.vat_amount).toFixed(2) : ""),
        csvField(deductibleAmount.toFixed(2)),
        csvField(e.is_deductible ? "Y" : "N"),
        csvField(e.notes),
        csvField(e.receipt_url ? "Y" : "N"),
        csvField(e.tax_year),
      ].join(","));
    }
    lines.push(["", csvField(`Subtotal: ${cat} (${rows.length})`), "", "", amount.toFixed(2), vat.toFixed(2), deductible.toFixed(2)].join(","));
    lines.push("");
    totalAmount += amount; totalVat += vat; totalDeductible += deductible;
  }
  lines.push(["", csvField(`Total (${expenses.length} expenses)`), "", "", totalAmount.toFixed(2), totalVat.toFixed(2), totalDeductible.toFixed(2)].join(","));
  return BOM + lines.join("\r\n");
}

export interface RangeCSVOptions {
  userId: string;
  range: DateRange;
  /** Canonical category labels to include; null for every category. */
  categories: string[] | null;
  includePersonal: boolean;
}

/** Loads, filters and shares the by-category spreadsheet. Returns how many expenses it held. */
export async function exportExpensesByCategoryCSV(opts: RangeCSVOptions): Promise<number> {
  const { userId, range, categories, includePersonal } = opts;
  const years = taxYearsInRange(range);
  const [all, profile, lbs] = await Promise.all([
    expenseService.getExpensesInRange(userId, range.start, range.end),
    profileService.getProfile(userId),
    Promise.all(years.map((y) => loadVehicleLogbook(userId, y))),
  ]);
  const expenses = all.filter(
    (e) =>
      (includePersonal || e.is_deductible) &&
      (!categories || categories.includes(canonicalCategory(e.category))),
  );
  if (expenses.length === 0) return 0;

  const csv = generateCategoryCSV(
    expenses,
    profile?.vat_registered ?? false,
    Object.fromEntries(years.map((y, i) => [y, lbs[i]])),
    [
      "MyExpense expenses by category",
      `Dates: ${rangeLabel(range)}`,
      `Categories: ${categories ? categories.join("; ") : "All"}`,
      includePersonal ? "Includes personal expenses" : "Deductible expenses only",
    ],
  );
  await shareCsvFile(csv, `MyExpense_Expenses_${range.start}_to_${range.end}.csv`, "MyExpense expenses");
  return expenses.length;
}

/** Writes a CSV to the cache folder and opens the share sheet for it. */
export async function shareCsvFile(csv: string, fileName: string, dialogTitle: string): Promise<void> {
  const file = new File(Paths.cache, fileName);
  file.write(csv, { encoding: "utf8" });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device. Please use a physical device.");
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: "text/csv",
    dialogTitle,
    UTI: "public.comma-separated-values-text",
  });
}
