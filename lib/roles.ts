// ─── Earning type (Phase 2, A0/A2/A4/A5) ──────────────────────────────────────
// How someone earns decides what the app shows them: the Home hero, the tab
// bar, the add menu and which SARS dates apply.
//
//   self_employed  freelancers, contractors and sole proprietors (today's app)
//   employee       salary earners with an IRP5
//   employer       owners of a (Pty) Ltd or CC (company workspace)
//
// Stored in profiles.earning_type. NULL means it was never picked (every
// account from before Phase 2), and it's derived from profiles.work_type the
// way the app has always treated people: "employed" is an employee, anything
// else (including no work type) is self-employed.
//
// work_type is kept and still decides the vehicle rules (lib/workType.ts).
// Changing the earning type keeps the two in step (workTypeForEarningType),
// and a database trigger does the same when an older build changes work_type.
// Changing either never deletes records; it only changes what is shown.
// ─────────────────────────────────────────────────────────────────────────────

import { isEnabled } from "@/lib/featureFlags";
import { getActiveCompanyId } from "@/lib/workspace";
import { colour } from "@/tokens";

export type EarningType = "self_employed" | "employee" | "employer";

export const EARNING_TYPES: EarningType[] = ["employer", "employee", "self_employed"];

// The choice made on the welcome screen, before there is an account to save
// it to. ProfileSetupPrompt (app/_layout.tsx) saves it on first sign-in.
export const PENDING_EARNING_TYPE_KEY = "@myexpense:pending_earning_type";

export function isEarningType(v: unknown): v is EarningType {
  return v === "self_employed" || v === "employee" || v === "employer";
}

/** The earning type a profile row stands for. */
export function earningTypeOf(
  profile: { earning_type?: string | null; work_type?: string | null } | null | undefined,
): EarningType {
  if (isEarningType(profile?.earning_type)) return profile.earning_type;
  return profile?.work_type === "employed" ? "employee" : "self_employed";
}

const SELF_EMPLOYED_WORK_TYPES = ["sole", "freelancer", "contractor", "other"];

/**
 * The work_type to save alongside a new earning type. Employees are
 * "employed". The self-employed and employers keep a self-employed work type
 * they already picked (sole, freelancer, contractor, other); otherwise it's
 * cleared, since we don't know which of the three they are and won't guess.
 * My profile still lets them pick one.
 */
export function workTypeForEarningType(earning: EarningType, current: string | null | undefined): string | null {
  if (earning === "employee") return "employed";
  return current && SELF_EMPLOYED_WORK_TYPES.includes(current) ? current : null;
}

/** Which earning types can be picked in this build. Employer needs the
 *  company workspace, so it only appears once that is built. */
export function pickableEarningTypes(): EarningType[] {
  return EARNING_TYPES.filter((t) => t !== "employer" || isEnabled("phase2_company"));
}

/** The earning type a person sees in this build. An employer in a build
 *  without the company workspace sees the self-employed app, so they never
 *  land on a screen that doesn't exist yet. */
export function effectiveEarningType(t: EarningType): EarningType {
  if (!isEnabled("phase2_roles")) return t === "employee" ? "employee" : "self_employed";
  if (t === "employer" && !isEnabled("phase2_company")) return "self_employed";
  return t;
}

/**
 * How the person's own side works. A company owner can also be a director
 * and an employee of their company (profiles.paid_by_own_company): with no
 * company open, their own side ("Me") is then an employee's (IRP5s, PAYE,
 * travel allowance, employee tax pack and dates). With a company open, and
 * for everyone else, it is effectiveEarningType. Needs phase2_employee for
 * the employee screens; without it the owner's own side stays self-employed.
 */
export function sideRole(
  t: EarningType,
  paidByOwnCompany: boolean,
  companyOpen: boolean = !!getActiveCompanyId(),
): EarningType {
  const e = effectiveEarningType(t);
  if (e === "employer" && paidByOwnCompany && !companyOpen && isEnabled("phase2_employee")) return "employee";
  return e;
}

/** sideRole from a profile row (services, where there is no store). */
export function sideRoleOf(
  profile: { earning_type?: string | null; work_type?: string | null; paid_by_own_company?: boolean | null } | null | undefined,
  companyOpen: boolean = !!getActiveCompanyId(),
): EarningType {
  return sideRole(earningTypeOf(profile), profile?.paid_by_own_company === true, companyOpen);
}

// ── Copy for the three choices ────────────────────────────────────────────────

type Choice = {
  /** Welcome screen card title (A0). */
  welcomeTitle: string;
  /** Welcome screen card line. */
  welcomeSub: () => string;
  /** Confirm details and How you earn title (A2, A4) and the Me tab value. */
  label: string;
  /** Confirm details and How you earn line. */
  sub: string;
  icon: "building.2.fill" | "person.text.rectangle.fill" | "laptopcomputer";
  iconBg: string;
  /** One line shown after saving on How you earn (A4). */
  savedNotice: () => string;
};

export const EARNING_CHOICES: Record<EarningType, Choice> = {
  employer: {
    welcomeTitle: "For employers",
    welcomeSub: () => "Staff claims, company tax and VAT",
    label: "Employer",
    sub: "I run a company, (Pty) Ltd or CC",
    icon: "building.2.fill",
    iconBg: colour.primary,
    savedNotice: () => "Saved. Your Home now shows your company.",
  },
  employee: {
    welcomeTitle: "For employees",
    welcomeSub: () =>
      isEnabled("phase2_employee") ? "Logbook, travel claim and your IRP5" : "Work trip logbook and your IRP5",
    label: "Employee",
    sub: "I earn a salary and get an IRP5",
    icon: "person.text.rectangle.fill",
    iconBg: colour.primary,
    savedNotice: () =>
      isEnabled("phase2_employee")
        ? "Saved. Your Home now shows your logbook, travel claim and IRP5."
        : "Saved. Your Home now shows your salary and the tax taken off it.",
  },
  self_employed: {
    welcomeTitle: "For the self-employed",
    welcomeSub: () => "Freelancers, contractors and sole proprietors",
    label: "Self-employed",
    sub: "Freelancer, contractor or sole proprietor",
    icon: "laptopcomputer",
    iconBg: colour.brandTeal,
    savedNotice: () => "Saved. Your Home now shows your income and expenses.",
  },
};

// ── Tab bar and add menu (A5) ─────────────────────────────────────────────────
// The tab bar design is the live one (app/(tabs)/_layout.tsx and
// components/MXTabBar.tsx); only the second tab and the add menu change.

export type FabAction = { label: string; subtitle: string; icon: string; route: string };

export type SecondTab = { label: string; icon: string; route: string };

const SCAN_RECEIPT: FabAction = { label: "Scan receipt", subtitle: "Camera or gallery", icon: "camera.fill", route: "/scan-receipt-camera" };
const ADD_EXPENSE: FabAction = { label: "Add expense", subtitle: "Scan or enter manually", icon: "creditcard.fill", route: "/add-expense-manual" };
const ADD_INCOME: FabAction = { label: "Add income", subtitle: "Invoice or payment", icon: "dollarsign.circle.fill", route: "/add-income" };

const LIVE_FAB_ACTIONS: FabAction[] = [SCAN_RECEIPT, ADD_EXPENSE, ADD_INCOME];

/** tracksTrips: false hides "Add work trip" for an employee whose travel
 *  check says trips don't count (stores/travelCheckStore.ts useMayTrackTrips). */
export function fabActionsFor(t: EarningType, tracksTrips = true): FabAction[] {
  if (!isEnabled("phase2_roles")) return LIVE_FAB_ACTIONS;
  switch (effectiveEarningType(t)) {
    case "employee":
      return [
        SCAN_RECEIPT,
        { label: "Add IRP5", subtitle: "From your employer", icon: "doc.text.fill", route: "/add-irp5-income" },
        ...(tracksTrips
          ? [{ label: "Add work trip", subtitle: "Start, stop or add it later", icon: "car.fill", route: "/mileage-tracker" }]
          : []),
      ];
    case "employer":
      return LIVE_FAB_ACTIONS;
    default:
      return [
        ...LIVE_FAB_ACTIONS,
        { label: "Add IRP5 or IT3(a)", subtitle: "Tax certificate from a client", icon: "doc.text.fill", route: "/add-irp5-income" },
      ];
  }
}

const TRACK_TAB: SecondTab = { label: "Track", icon: "car.fill", route: "/mileage-tracker" };
const DEDUCTIONS_TAB: SecondTab = { label: "Deductions", icon: "custom.deductions", route: "/deductions" };
const TEAM_TAB: SecondTab = { label: "Team", icon: "person.2.fill", route: "/team" };

/**
 * Track for everyone, except employees whose travel check (B2) says they keep
 * no logbook: they get Deductions instead. Pass keepsLogbook from
 * lib/travelCheck.ts employeeKeepsLogbook; it is only read with phase2_employee.
 * An employer with a company open gets Team (D1); in their personal profile
 * they get Track like everyone else.
 */
export function secondTabFor(t: EarningType, keepsLogbook = true, companyOpen = false): SecondTab {
  if (companyOpen && isEnabled("phase2_company") && effectiveEarningType(t) === "employer") return TEAM_TAB;
  if (!isEnabled("phase2_employee")) return TRACK_TAB;
  if (effectiveEarningType(t) === "employee" && !keepsLogbook) return DEDUCTIONS_TAB;
  return TRACK_TAB;
}

// ── Home hero palette (brief 5.2) ─────────────────────────────────────────────

export type HeroPalette = { bg: string; large: string; small: string; dot: string };

export function heroPaletteFor(t: EarningType): HeroPalette {
  switch (effectiveEarningType(t)) {
    case "employee":
      return { bg: colour.heroEmployeeBg, large: colour.heroEmployeeLarge, small: colour.heroEmployeeSmall, dot: colour.brandTeal };
    case "employer":
      return { bg: colour.heroEmployerBg, large: colour.heroEmployerLarge, small: colour.heroEmployerSmall, dot: colour.gold };
    default:
      return { bg: colour.heroSelfBg, large: colour.heroSelfLarge, small: colour.heroSelfSmall, dot: colour.primary };
  }
}
