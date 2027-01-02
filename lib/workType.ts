// ─── Work type ────────────────────────────────────────────────────────────────
// profiles.work_type holds the id picked on Profile setup. It decides which
// SARS rules apply to vehicle travel:
//
// • sole / freelancer / contractor (and "other" or unset, the app's default):
//   trading in their own name under s11(a). They claim actual vehicle costs ×
//   logbook business-use %, plus s11(e) wear & tear.
// • employed: a salaried employee can't deduct vehicle costs this way. Travel
//   is only claimable against a travel allowance from the employer (s8(1)(b)),
//   which MyExpense doesn't support yet, so no vehicle deduction is created.
// ─────────────────────────────────────────────────────────────────────────────

export const WORK_TYPES = [
  { id: "sole", label: "Sole proprietor" },
  { id: "freelancer", label: "Freelancer" },
  { id: "contractor", label: "Independent contractor" },
  { id: "employed", label: "Salaried employee" },
  { id: "other", label: "Other" },
] as const;

// The work type picked on onboarding, before there's an account to save it
// to. ProfileSetupPrompt (app/_layout.tsx) writes it to profiles.work_type on
// first sign-in, so every new account has one even if Profile setup is skipped.
export const PENDING_WORK_TYPE_KEY = "@myexpense:pending_work_type";

export function isWorkTypeId(value: unknown): value is (typeof WORK_TYPES)[number]["id"] {
  return WORK_TYPES.some((w) => w.id === value);
}

/** Label for exports and screens. Someone who chose "Self-employed" (Phase 2,
 *  profiles.earning_type) without picking freelancer, contractor or sole
 *  proprietor is shown as "Self-employed" rather than guessed. */
export function workTypeLabel(workType: string | null | undefined, earningType?: string | null): string {
  if (!workType && earningType === "self_employed") return "Self-employed";
  return WORK_TYPES.find((w) => w.id === workType)?.label ?? workType ?? "Sole proprietor";
}

export function claimsVehicleCostsAsBusiness(workType: string | null | undefined): boolean {
  return workType !== "employed";
}

/** Phase 2 employee builds, for an employee whose travel check says they may
 *  claim travel (lib/travelCheck.ts). */
export const EMPLOYEE_TRAVEL_CLAIM_NOTE =
  "Your employer pays you a travel allowance, so you can claim the work share of your car costs and wear and tear against it. Wear and tear is your car's price spread over 7 years. See your travel claim on Home.";

/** The vehicle note for an employee: the travel claim one if they may claim. */
export const employeeVehicleNote = (canClaimTravel: boolean) =>
  canClaimTravel ? EMPLOYEE_TRAVEL_CLAIM_NOTE : EMPLOYEE_VEHICLE_NOTE;

export const EMPLOYEE_VEHICLE_NOTE =
  "As an employee, you can't claim your vehicle costs or wear & tear. You can only claim work travel if your employer pays you a travel allowance. Your logbook still keeps a record of your trips.";
