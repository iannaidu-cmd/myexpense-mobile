import { useEffect } from "react";
import { create } from "zustand";
import { isEnabled } from "@/lib/featureFlags";
import { canClaimTravel, employeeKeepsLogbook, employeeMayTrackTrips, type TravelAnswers } from "@/lib/travelCheck";
import { effectiveEarningType } from "@/lib/roles";
import { useExpenseStore } from "@/stores/expenseStore";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";

// The employee travel check answers (B1/B2), from the profile. Only loaded in
// builds with phase2_employee; elsewhere it stays null and nothing reads it.

interface TravelCheckStore {
  answers: TravelAnswers | null;
  loadedFor: string | null;
  load: (force?: boolean) => Promise<void>;
  save: (a: TravelAnswers) => Promise<void>;
}

export const useTravelCheckStore = create<TravelCheckStore>((set, get) => ({
  answers: null,
  loadedFor: null,

  load: async (force = false) => {
    if (!isEnabled("phase2_employee")) return;
    const userId = useAuthStore.getState().user?.id ?? null;
    if (!userId) {
      set({ answers: null, loadedFor: null });
      return;
    }
    if (!force && get().loadedFor === userId) return;
    try {
      const p = await profileService.getProfile(userId);
      set({
        answers: {
          allowance: p?.travel_allowance_type ?? null,
          commissionOverHalf: p?.commission_over_half ?? null,
          hasCompanyCar: p?.has_company_car ?? null,
          taxYear: p?.travel_check_tax_year ?? null,
        },
        loadedFor: userId,
      });
    } catch {
      // Offline: keep the last answers.
    }
  },

  save: async (a) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) throw new Error("Not signed in");
    await profileService.updateProfile(userId, {
      travel_allowance_type: a.allowance,
      commission_over_half: a.commissionOverHalf,
      has_company_car: a.hasCompanyCar,
      travel_check_tax_year: a.taxYear,
    });
    set({ answers: a, loadedFor: userId });
  },
}));

/** Whether the employee keeps a logbook (Track tab) this tax year. Loads the
 *  answers on first use. Always true in builds without phase2_employee. */
export function useKeepsLogbook(): boolean {
  const answers = useTravelCheckStore((s) => s.answers);
  const load = useTravelCheckStore((s) => s.load);
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const on = isEnabled("phase2_employee");
  useEffect(() => { if (on && userId) load(); }, [on, userId, load]);
  return on ? employeeKeepsLogbook(answers, taxYear) : true;
}

/** Whether this person may open the trip tracker. Always true for the
 *  self-employed, employers and builds without phase2_employee; employees
 *  need a travel check result that uses trips (lib/travelCheck.ts). */
export function useMayTrackTrips(): boolean {
  const answers = useTravelCheckStore((s) => s.answers);
  const load = useTravelCheckStore((s) => s.load);
  const userId = useAuthStore((s) => s.user?.id);
  const earningType = useAuthStore((s) => s.earningType);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const on = isEnabled("phase2_employee") && effectiveEarningType(earningType) === "employee";
  useEffect(() => { if (on && userId) load(); }, [on, userId, load]);
  return on ? employeeMayTrackTrips(answers, taxYear) : true;
}

/** Whether the employee may claim travel this tax year (B2). Always false in
 *  builds without phase2_employee. */
export function useCanClaimTravel(): boolean {
  const answers = useTravelCheckStore((s) => s.answers);
  const load = useTravelCheckStore((s) => s.load);
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const on = isEnabled("phase2_employee");
  useEffect(() => { if (on && userId) load(); }, [on, userId, load]);
  return on && canClaimTravel(answers, taxYear);
}
