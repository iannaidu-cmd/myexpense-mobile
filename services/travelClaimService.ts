// ─── Employee travel claim (Phase 2, B5) ──────────────────────────────────────
// Loads what lib/travelCheck.ts travelClaim() needs for one tax year. Returns
// null unless the build has phase2_employee and the person is an employee who
// may claim travel this tax year, so live builds and everyone else are
// untouched.
// ─────────────────────────────────────────────────────────────────────────────

import { isEnabled } from "@/lib/featureFlags";
import { earningTypeOf } from "@/lib/roles";
import { canClaimTravel, travelClaim, type TravelAnswers, type TravelClaim } from "@/lib/travelCheck";
import { expenseService } from "@/services/expenseService";
import { irp5Service } from "@/services/irp5Service";
import { profileService } from "@/services/profileService";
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
  if (earningTypeOf(profile) !== "employee") return null;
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

/**
 * What a Phase 2 employee's tax estimate changes by: the travel claim to take
 * off taxable income, and tax already paid (at least the PAYE on this year's
 * IRP5s; more if they typed in a higher figure, e.g. provisional tax on side
 * income). Everyone else gets { travelClaim: 0, taxAlreadyPaid: typed }.
 */
export async function employeeEstimateAdjustments(
  userId: string,
  taxYear: string,
  typedTaxAlreadyPaid: number,
): Promise<{ travelClaim: number; taxAlreadyPaid: number; paye: number }> {
  const none = { travelClaim: 0, taxAlreadyPaid: typedTaxAlreadyPaid, paye: 0 };
  if (!isEnabled("phase2_employee")) return none;
  const profile = await profileService.getProfile(userId);
  if (earningTypeOf(profile) !== "employee") return none;
  const [claim, paye] = await Promise.all([
    loadTravelClaim(userId, taxYear),
    payeFromIRP5s(userId, taxYear),
  ]);
  return {
    travelClaim: claim?.claim ?? 0,
    taxAlreadyPaid: Math.max(Number(typedTaxAlreadyPaid ?? 0), paye),
    paye,
  };
}
