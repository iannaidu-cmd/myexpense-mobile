// ─── Employee travel check (Phase 2, B1/B2) and travel claim (B5) ─────────────
// Three questions decide whether an employee may claim travel:
//   1. Does your employer pay you a travel allowance?
//        fixed       a fixed amount each month   (IRP5 code 3701)
//        reimbursive paid per kilometre, taxed   (IRP5 code 3702)
//        km_only     only pays back kilometres, with no tax (IRP5 code 3703)
//        none        pays nothing for travel
//   2. Is more than half of your pay commission?
//   3. Do you have a company car?
// Answers live on the profile (travel_allowance_type, commission_over_half,
// has_company_car) with the tax year they were given for, and are asked again
// each tax year and when a new IRP5 is added.
//
// The claim itself is actual costs only (decided by Ian, 2026-12-10): the car
// running costs logged for the year × the work share from the logbook (work
// km ÷ km on the odometer), capped at the taxable travel allowance on the
// IRP5s. No SARS cost table or rate per km. Commission earners without an
// allowance claim against their commission, so there is no allowance cap.
// ─────────────────────────────────────────────────────────────────────────────

import {
  fullCost,
  isVehicleRunningCost,
  logbookRatioFor,
  type VehicleLogbook,
} from "@/lib/vehicleClaim";

export type TravelAllowanceType = "fixed" | "reimbursive" | "km_only" | "none";
export type TravelAllowanceCode = "3701" | "3702" | "3703";

export const ALLOWANCE_CODE: Record<Exclude<TravelAllowanceType, "none">, TravelAllowanceCode> = {
  fixed: "3701",
  reimbursive: "3702",
  km_only: "3703",
};

export function allowanceTypeForCode(code: string | null | undefined): TravelAllowanceType | null {
  if (code === "3701") return "fixed";
  if (code === "3702") return "reimbursive";
  if (code === "3703") return "km_only";
  return null;
}

/** Codes 3701 and 3702 are taxable and count as income; 3703 is not. */
export const isTaxableAllowanceCode = (code: string | null | undefined) => code === "3701" || code === "3702";

export interface TravelAnswers {
  allowance: TravelAllowanceType | null;
  commissionOverHalf: boolean | null;
  hasCompanyCar: boolean | null;
  taxYear: string | null;
}

export type TravelResult = "claim" | "km_only" | "none" | "company_car";

/** True when every question was answered for this tax year. */
export function answeredFor(a: TravelAnswers | null, taxYear: string): a is TravelAnswers {
  return !!a && a.taxYear === taxYear && a.allowance != null && a.commissionOverHalf != null && a.hasCompanyCar != null;
}

/** The B2 result for a full set of answers. */
export function travelResult(a: Pick<TravelAnswers, "allowance" | "commissionOverHalf" | "hasCompanyCar">): TravelResult {
  if (a.allowance === "fixed" || a.allowance === "reimbursive" || a.commissionOverHalf) return "claim";
  if (a.hasCompanyCar) return "company_car";
  if (a.allowance === "km_only") return "km_only";
  return "none";
}

/** Whether the employee gets the Track tab (a logbook) rather than Deductions.
 *  Before the check is done for the year, Track stays as it is today. */
export function employeeKeepsLogbook(a: TravelAnswers | null, taxYear: string): boolean {
  if (!answeredFor(a, taxYear)) return true;
  const r = travelResult(a);
  return r === "claim" || r === "company_car";
}

export function canClaimTravel(a: TravelAnswers | null, taxYear: string): boolean {
  return answeredFor(a, taxYear) && travelResult(a) === "claim";
}

// ── B5: the claim ────────────────────────────────────────────────────────────

interface ExpenseLike {
  category: string;
  amount: number | string;
  gross_amount?: number | string | null;
  vehicle_id?: string | null;
  wear_and_tear_vehicle_id?: string | null;
}

interface AllowanceLike {
  travelAllowanceCode?: string | null;
  travelAllowance?: number | null;
}

export interface TravelClaim {
  /** Taxable travel allowance on this year's IRP5s (3701 + 3702). */
  allowance: number;
  /** IRP5 codes the allowance came from. */
  allowanceCodes: TravelAllowanceCode[];
  /** Car running costs logged for the year, in full. */
  carCosts: number;
  /** Work km and km on the odometer, for vehicles with both readings. */
  workKm: number;
  totalKm: number;
  /** Work km ÷ odometer km (0-1), or null until the odometer readings are in. */
  workShare: number | null;
  /** Car costs × work share, before the cap. */
  beforeCap: number;
  /** What may be claimed: beforeCap, capped at the allowance (when there is one). */
  claim: number;
  /** True when the allowance cap lowered the claim. */
  capped: boolean;
  /** Null when there is no cap (commission earner with no allowance). */
  cap: number | null;
  /** The latest odometer reading is from before the year ended. */
  isEstimate: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function travelClaim(
  expenses: ExpenseLike[],
  logbook: VehicleLogbook,
  irp5s: AllowanceLike[],
  commissionOverHalf: boolean,
): TravelClaim {
  // The logbook a salaried employee loads says "no vehicle costs" (that is
  // the self-employed rule). Here the employee may claim, so it's switched on.
  const lb: VehicleLogbook = { ...logbook, claimsVehicleCosts: true };
  let carCosts = 0;
  let beforeCap = 0;
  for (const e of expenses) {
    if (!isVehicleRunningCost(e)) continue;
    const full = fullCost(e);
    carCosts += full;
    beforeCap += full * logbookRatioFor(e, lb);
  }
  carCosts = round2(carCosts);
  beforeCap = round2(beforeCap);

  const codes: TravelAllowanceCode[] = [];
  let allowance = 0;
  for (const c of irp5s) {
    if (!isTaxableAllowanceCode(c.travelAllowanceCode)) continue;
    allowance += Number(c.travelAllowance ?? 0);
    const code = c.travelAllowanceCode as TravelAllowanceCode;
    if (!codes.includes(code)) codes.push(code);
  }
  allowance = round2(allowance);

  const cap = allowance > 0 ? allowance : commissionOverHalf ? null : 0;
  const claim = cap == null ? beforeCap : Math.min(beforeCap, cap);
  return {
    allowance,
    allowanceCodes: codes,
    carCosts,
    workKm: logbook.workKm ?? 0,
    totalKm: logbook.totalKm ?? 0,
    workShare: logbook.overall,
    beforeCap,
    claim: round2(claim),
    capped: cap != null && beforeCap > cap,
    cap,
    isEstimate: logbook.estimateFrom != null,
  };
}
