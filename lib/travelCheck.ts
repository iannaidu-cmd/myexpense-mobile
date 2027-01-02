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
// running costs logged for the year plus wear and tear, × the work share from
// the logbook (work km ÷ km on the odometer), capped at the taxable travel
// allowance on the IRP5s. No SARS cost table or rate per km. Commission
// earners without an allowance claim against their commission, so there is
// no allowance cap.
//
// Wear and tear for an employee is NOT the self-employed s11(e) rule
// (lib/wearAndTear.ts). For a travel allowance, SARS spreads it over seven
// years from the date the car was bought, on a cost of at most the cap for
// the tax year claimed (lib/taxRules.ts travelVehicleCostCap: R800 000 for
// 2025/26, R920 000 for 2026/27), pro rata in the year it was bought. Cost includes VAT, which
// an employee can't claim back. Sources: SARS Interpretation Note 14 and the
// ITR12 comprehensive guide (seven years, pro rata); SARS eLogbook 2025/26
// and 2026/27 (the cap). The months rule matches lib/wearAndTear.ts: the
// month bought and the month sold both count.
// ─────────────────────────────────────────────────────────────────────────────

import { taxDataForYear } from "@/lib/taxRules";
import { monthsInUse } from "@/lib/wearAndTear";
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
 *  Most employees can't claim for their car, so until the travel check for
 *  the year says they can (or have a company car), they get Deductions and
 *  Home asks them to do the check. */
export function employeeKeepsLogbook(a: TravelAnswers | null, taxYear: string): boolean {
  if (!answeredFor(a, taxYear)) return false;
  const r = travelResult(a);
  return r === "claim" || r === "company_car";
}

/** Whether the employee may open the trip tracker at all: a logbook for SARS,
 *  or a trip log for an employer that pays per km. */
export function employeeMayTrackTrips(a: TravelAnswers | null, taxYear: string): boolean {
  return answeredFor(a, taxYear) && travelResult(a) !== "none";
}

export function canClaimTravel(a: TravelAnswers | null, taxYear: string): boolean {
  return answeredFor(a, taxYear) && travelResult(a) === "claim";
}

// ── Wear and tear on a travel allowance ──────────────────────────────────────

export const TRAVEL_WEAR_AND_TEAR_YEARS = 7;

export interface TravelVehicle {
  id: string;
  purchasePrice: number | null;
  acquiredDate: string | null; // YYYY-MM-DD
  soldDate?: string | null;
}

const startYearOf = (taxYear: string) => parseInt(taxYear.slice(0, 4), 10);
const label = (y: number) => `${y}/${String(y + 1).slice(-2)}`;
const taxYearOfDate = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return m >= 3 ? y : y - 1;
};

/** Wear and tear for one tax year, before the work share: the cost (at most
 *  that tax year's cap) ÷ 7 for each month held, until 84 months from the
 *  month bought are used up. 0 without a price and date bought, before it was
 *  bought or after it was sold. */
export function travelWearAndTear(v: TravelVehicle, taxYear: string): number {
  if (!(v.purchasePrice && v.purchasePrice > 0) || !v.acquiredDate) return 0;
  const target = startYearOf(taxYear);
  const first = taxYearOfDate(v.acquiredDate);
  if (target < first) return 0;
  let monthsBefore = 0;
  for (let y = first; y < target; y++) monthsBefore += monthsInUse(v.acquiredDate, label(y), v.soldDate);
  const monthsLeft = TRAVEL_WEAR_AND_TEAR_YEARS * 12 - monthsBefore;
  const months = Math.min(monthsInUse(v.acquiredDate, taxYear, v.soldDate), Math.max(monthsLeft, 0));
  if (months <= 0) return 0;
  const cost = Math.min(v.purchasePrice, taxDataForYear(taxYear).travelVehicleCostCap);
  return round2(((cost / TRAVEL_WEAR_AND_TEAR_YEARS) * months) / 12);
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
  /** Wear and tear for the year, before the work share (vehicles with a work share). */
  wearAndTear: number;
  /** Vehicles in the logbook with no price or date bought, so no wear and tear. */
  vehiclesMissingPrice: string[];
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
  vehicles: TravelVehicle[] = [],
  taxYear?: string,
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
  let wearAndTear = 0;
  const vehiclesMissingPrice: string[] = [];
  if (taxYear) {
    for (const v of vehicles) {
      const share = logbook.byVehicle[v.id];
      if (share == null) continue; // no odometer readings for it this year
      if (!(v.purchasePrice && v.purchasePrice > 0) || !v.acquiredDate) {
        vehiclesMissingPrice.push(v.id);
        continue;
      }
      const wt = travelWearAndTear(v, taxYear);
      wearAndTear += wt;
      beforeCap += wt * share;
    }
  }
  carCosts = round2(carCosts);
  wearAndTear = round2(wearAndTear);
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
    wearAndTear,
    vehiclesMissingPrice,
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
