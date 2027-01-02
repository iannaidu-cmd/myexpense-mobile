// ─── Employee travel claim (Phase 2, B5) ──────────────────────────────────────
// Loads what lib/travelCheck.ts travelClaim() needs for one tax year. Returns
// null unless the build has phase2_employee and the person is an employee who
// may claim travel this tax year, so live builds and everyone else are
// untouched.
// ─────────────────────────────────────────────────────────────────────────────

import { isEnabled } from "@/lib/featureFlags";
import { sideRoleOf } from "@/lib/roles";
import { canClaimTravel, travelClaim, type TravelAnswers, type TravelClaim } from "@/lib/travelCheck";
import { expenseService, type ExpenseTotals } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { incomeExVat } from "@/lib/vat";
import { irp5Service } from "@/services/irp5Service";
import { profileService } from "@/services/profileService";
import { foreignEmploymentExemption } from "@/lib/workingAbroad";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { vehicleService } from "@/services/vehicleService";

export function answersFromProfile(p: {
  travel_allowance_type?: TravelAnswers["allowance"];
  commission_over_half?: boolean | null;
  has_company_car?: boolean | null;
  travel_check_tax_year?: string | null;
} | null): TravelAnswers {
  return {
    allowance: p?.travel_allowance_type ?? null,
    commissionOverHalf: p?.commission_over_half ?? null,
    hasCompanyCar: p?.has_company_car ?? null,
    taxYear: p?.travel_check_tax_year ?? null,
  };
}

export async function loadTravelClaim(userId: string, taxYear: string): Promise<TravelClaim | null> {
  if (!isEnabled("phase2_employee")) return null;
  const profile = await profileService.getProfile(userId);
  // An owner paid a salary by their company counts too (lib/roles.ts).
  if (sideRoleOf(profile, false) !== "employee") return null;
  const answers = answersFromProfile(profile);
  if (!canClaimTravel(answers, taxYear)) return null;

  const [expenses, logbook, irp5s, vehicles] = await Promise.all([
    expenseService.getExpenses(userId, taxYear),
    loadVehicleLogbook(userId, taxYear),
    irp5Service.list(userId),
    vehicleService.getVehicles(userId),
  ]);
  return travelClaim(
    expenses,
    logbook,
    irp5s
      .filter((c) => c.tax_year === taxYear)
      .map((c) => ({ travelAllowanceCode: c.travel_allowance_code, travelAllowance: c.travel_allowance })),
    answers.commissionOverHalf === true,
    vehicles,
    taxYear,
  );
}

/** PAYE on this tax year's IRP5s in the database (phase2_employee builds). */
export async function payeFromIRP5s(userId: string, taxYear: string): Promise<number> {
  if (!isEnabled("phase2_employee")) return 0;
  const rows = await irp5Service.list(userId);
  return rows.filter((r) => r.tax_year === taxYear).reduce((s, r) => s + r.paye, 0);
}

export interface EmployeeAdjustments {
  /** Travel claim to take off taxable income (B5). */
  travelClaim: number;
  /** Tax already paid: at least the PAYE on this year's IRP5s; more if a
   *  higher figure was typed in (e.g. provisional tax on side income). */
  taxAlreadyPaid: number;
  paye: number;
  /** Pension/provident contributions on this year's IRP5s (4001), counted
   *  with RA contributions for the retirement deduction. */
  retirementFromWork: number;
  /** Foreign employment income that may be tax-free (B7b, s10(1)(o)(ii)). */
  foreignExempt: number;
  /** An employee without side income: of their logged expenses only the home
   *  office counts (SARS allows employees few deductions; the car goes
   *  through the travel claim). False for everyone else. */
  homeOfficeOnly: boolean;
}

/** The expenses that come off taxable income, after the employee rule above. */
export function deductionsFor(totals: ExpenseTotals, adj: Pick<EmployeeAdjustments, "homeOfficeOnly">): number {
  return adj.homeOfficeOnly ? totals.homeOfficeDeductions ?? 0 : totals.totalDeductions;
}

/** B10: side income for an employee, i.e. income not from an IRP5, and the
 *  expenses that go with it (everything claimable except the home office). */
export async function sideIncomeTotals(userId: string, taxYear: string): Promise<{ income: number; expenses: number }> {
  const [incomeRows, totals] = await Promise.all([
    incomeService.getIncome(userId, taxYear),
    expenseService.getTotals(userId, taxYear),
  ]);
  // IRP5 salary is saved as income with category "IRP5" (add-irp5-income.tsx).
  const income = incomeRows
    .filter((r) => r.category !== "IRP5")
    .reduce((t, r) => t + incomeExVat(r), 0);
  return {
    income: Math.round(income * 100) / 100,
    expenses: Math.round((totals.totalDeductions - (totals.homeOfficeDeductions ?? 0)) * 100) / 100,
  };
}

/**
 * What a Phase 2 employee's tax estimate changes by. Everyone else (and every
 * live build) gets no change: { 0, typed tax paid, 0, 0, 0 }.
 * abroad: the saved working-abroad answers from the estimate row.
 */
export async function employeeEstimateAdjustments(
  userId: string,
  taxYear: string,
  typedTaxAlreadyPaid: number,
  abroad?: { days_abroad?: number | null; longest_stretch_abroad?: number | null; foreign_employment_income?: number | null } | null,
): Promise<EmployeeAdjustments> {
  const none: EmployeeAdjustments = {
    travelClaim: 0,
    taxAlreadyPaid: typedTaxAlreadyPaid,
    paye: 0,
    retirementFromWork: 0,
    foreignExempt: 0,
    homeOfficeOnly: false,
  };
  if (!isEnabled("phase2_employee")) return none;
  const profile = await profileService.getProfile(userId);
  if (sideRoleOf(profile, false) !== "employee") return none;
  const [claim, irp5s] = await Promise.all([loadTravelClaim(userId, taxYear), irp5Service.list(userId)]);
  const thisYear = irp5s.filter((r) => r.tax_year === taxYear);
  const paye = thisYear.reduce((t, r) => t + r.paye, 0);
  const retirementFromWork = thisYear.reduce((t, r) => t + r.pension, 0);
  const foreignExempt = abroad
    ? foreignEmploymentExemption({
        daysAbroad: abroad.days_abroad ?? null,
        longestStretch: abroad.longest_stretch_abroad ?? null,
        foreignIncome: abroad.foreign_employment_income != null ? Number(abroad.foreign_employment_income) : null,
      }).exempt
    : 0;
  return {
    travelClaim: claim?.claim ?? 0,
    taxAlreadyPaid: Math.max(Number(typedTaxAlreadyPaid ?? 0), paye),
    paye,
    retirementFromWork,
    foreignExempt,
    homeOfficeOnly: !profile?.has_side_income,
  };
}
