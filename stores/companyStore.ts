import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect } from "react";
import { create } from "zustand";
import { isEnabled } from "@/lib/featureFlags";
import { effectiveEarningType, sideRole, type EarningType } from "@/lib/roles";
import { setActiveCompanyId } from "@/lib/workspace";
import { companyService, type Company, type CompanyFields } from "@/services/companyService";
import { useAuthStore } from "@/stores/authStore";

// ─── Company workspace store (Phase 2, part 3) ────────────────────────────────
// The companies an employer owns and which workspace is open: a company, or
// the owner's personal profile (C2 switcher). The choice is remembered per
// person on this phone. lib/workspace.ts holds the same id for the services.
//
// Only used with phase2_company. Without it nothing loads and the workspace
// stays personal.
// ─────────────────────────────────────────────────────────────────────────────

const WORKSPACE_KEY = (userId: string) => `@myexpense:workspace:${userId}`;
const PERSONAL = "personal";

interface CompanyStore {
  companies: Company[];
  /** The open company, or null for the personal profile. */
  activeId: string | null;
  loadedFor: string | null;
  loading: boolean;
  load: (force?: boolean) => Promise<void>;
  switchTo: (companyId: string | null) => Promise<void>;
  create: (fields: CompanyFields & { name: string }) => Promise<Company>;
  update: (id: string, fields: CompanyFields) => Promise<Company>;
  reset: () => void;
}

export const useCompanyStore = create<CompanyStore>((set, get) => ({
  companies: [],
  activeId: null,
  loadedFor: null,
  loading: false,

  load: async (force = false) => {
    if (!isEnabled("phase2_company")) return;
    const userId = useAuthStore.getState().user?.id ?? null;
    if (!userId) {
      get().reset();
      return;
    }
    const key = `${userId}:${useAuthStore.getState().earningType}`;
    if (!force && get().loadedFor === key) return;
    set({ loading: true });
    try {
      const companies = await companyService.listOwned(userId);
      const saved = await AsyncStorage.getItem(WORKSPACE_KEY(userId));
      // A company workspace opens by default; the personal profile only when
      // the owner last switched to it.
      let activeId: string | null =
        saved === PERSONAL ? null : companies.find((c) => c.id === saved)?.id ?? companies[0]?.id ?? null;
      if (effectiveEarningType(useAuthStore.getState().earningType) !== "employer") activeId = null;
      setActiveCompanyId(activeId);
      set({ companies, activeId, loadedFor: key });
    } catch {
      // Offline: keep what we had.
    } finally {
      set({ loading: false });
    }
  },

  switchTo: async (companyId) => {
    const userId = useAuthStore.getState().user?.id;
    setActiveCompanyId(companyId);
    set({ activeId: companyId });
    if (userId) await AsyncStorage.setItem(WORKSPACE_KEY(userId), companyId ?? PERSONAL);
  },

  create: async (fields) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) throw new Error("Not signed in");
    const company = await companyService.create(userId, fields);
    set({ companies: [...get().companies, company] });
    await get().switchTo(company.id);
    return company;
  },

  update: async (id, fields) => {
    const company = await companyService.update(id, fields);
    set({ companies: get().companies.map((c) => (c.id === id ? company : c)) });
    return company;
  },

  reset: () => {
    setActiveCompanyId(null);
    set({ companies: [], activeId: null, loadedFor: null });
  },
}));

/** The open company, loading the list on first use. null in the personal
 *  profile and in builds without phase2_company. */
export function useActiveCompany(): Company | null {
  const userId = useAuthStore((s) => s.user?.id);
  const earningType = useAuthStore((s) => s.earningType);
  const load = useCompanyStore((s) => s.load);
  const activeId = useCompanyStore((s) => s.activeId);
  const companies = useCompanyStore((s) => s.companies);
  const on = isEnabled("phase2_company");
  useEffect(() => {
    if (on && userId) load();
  }, [on, userId, earningType, load]);
  if (!on) return null;
  return companies.find((c) => c.id === activeId) ?? null;
}

/** How the side the person is on works (lib/roles.ts sideRole): an owner
 *  paid a salary by their company is an employee on their own side, and an
 *  employer with a company open. Everyone else: effectiveEarningType. */
export function useSideRole(): EarningType {
  const earningType = useAuthStore((s) => s.earningType);
  const paid = useAuthStore((s) => s.paidByOwnCompany);
  const companyOpen = !!useActiveCompany();
  return sideRole(earningType, paid, companyOpen);
}
