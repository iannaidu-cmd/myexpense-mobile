import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { useEffect } from "react";
import { create } from "zustand";
import { isEnabled } from "@/lib/featureFlags";
import { newClientId, teamService, teamErrorCode, type CompanyInvite, type Membership } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";

// ─── Team store, staff side (Phase 2, part 4: D3, D4, D8) ─────────────────────
// The company the person works for (if any), invites waiting for them, the
// company's rate for work trips, and claims saved on the phone while offline.
// Only used with phase2_company.
// ─────────────────────────────────────────────────────────────────────────────

const QUEUE_KEY = (userId: string) => `@myexpense:claim_queue:${userId}`;

export interface QueuedClaim {
  clientId: string;
  expenseId: string | null;
  tripId: string | null;
  note: string;
  description: string;
  amount: number | null;
  savedAt: string;
}

interface TeamStore {
  membership: Membership | null;
  invites: CompanyInvite[];
  tripRate: number | null;
  queue: QueuedClaim[];
  loadedFor: string | null;
  load: (force?: boolean) => Promise<void>;
  /** Sends a claim, or keeps it on the phone when offline. */
  sendClaim: (c: Omit<QueuedClaim, "clientId" | "savedAt">) => Promise<"sent" | "queued">;
  flushQueue: () => Promise<void>;
  setSharing: (share: boolean) => Promise<void>;
  reset: () => void;
}

const isNetworkError = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  return !teamErrorCode(e) && /network|fetch|timed? ?out|offline/i.test(msg);
};

export const useTeamStore = create<TeamStore>((set, get) => ({
  membership: null,
  invites: [],
  tripRate: null,
  queue: [],
  loadedFor: null,

  load: async (force = false) => {
    if (!isEnabled("phase2_company")) return;
    const userId = useAuthStore.getState().user?.id ?? null;
    if (!userId) return get().reset();
    if (!force && get().loadedFor === userId) return;
    try {
      const raw = await AsyncStorage.getItem(QUEUE_KEY(userId));
      set({ queue: raw ? (JSON.parse(raw) as QueuedClaim[]) : [] });
    } catch {
      // A bad saved queue is dropped.
    }
    try {
      const [membership, invites, tripRate] = await Promise.all([
        teamService.membership(),
        teamService.invites(),
        teamService.tripRate(),
      ]);
      set({ membership, invites, tripRate, loadedFor: userId });
    } catch {
      // Offline: keep what we had.
    }
    get().flushQueue();
  },

  sendClaim: async (c) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) throw new Error("Not signed in");
    const item: QueuedClaim = { ...c, clientId: newClientId(), savedAt: new Date().toISOString() };
    const net = await NetInfo.fetch().catch(() => null);
    if (net && net.isConnected === false) {
      await saveQueue(userId, [...get().queue, item]);
      return "queued";
    }
    try {
      await teamService.sendClaim(item.clientId, { expenseId: item.expenseId, tripId: item.tripId }, item.note);
      return "sent";
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      await saveQueue(userId, [...get().queue, item]);
      return "queued";
    }
  },

  flushQueue: async () => {
    const userId = useAuthStore.getState().user?.id;
    const queue = get().queue;
    if (!userId || queue.length === 0) return;
    const left: QueuedClaim[] = [];
    for (const item of queue) {
      try {
        await teamService.sendClaim(item.clientId, { expenseId: item.expenseId, tripId: item.tripId }, item.note);
      } catch (e) {
        // Still offline: try again later. Refused (already claimed, no rate,
        // left the company): drop it, the record is still theirs.
        if (isNetworkError(e)) left.push(item);
      }
    }
    await saveQueue(userId, left);
  },

  setSharing: async (share) => {
    await teamService.setLogbookSharing(share);
    const m = get().membership;
    if (m) set({ membership: { ...m, shares_logbook: share } });
  },

  reset: () => set({ membership: null, invites: [], tripRate: null, queue: [], loadedFor: null }),
}));

async function saveQueue(userId: string, queue: QueuedClaim[]) {
  useTeamStore.setState({ queue });
  await AsyncStorage.setItem(QUEUE_KEY(userId), JSON.stringify(queue)).catch(() => {});
}

/** Loads the staff side once per person and sends saved claims when the
 *  phone is back online. Returns the store's state. */
export function useTeam() {
  const userId = useAuthStore((s) => s.user?.id);
  const state = useTeamStore();
  const on = isEnabled("phase2_company");
  useEffect(() => {
    if (on && userId) state.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, userId]);
  useEffect(() => {
    if (!on) return;
    return NetInfo.addEventListener((s) => {
      if (s.isConnected) useTeamStore.getState().flushQueue();
    });
  }, [on]);
  return state;
}

/** Whether the person's company plan includes claims (Growth or up). */
export function membershipHasClaims(m: Membership | null): boolean {
  return !!m && (m.plan === "growth" || m.plan === "plus");
}

/** The company whose claims this person sees (D5): the open company for an
 *  owner, or the company they are an admin of. */
export function useClaimsCompany(): { id: string; name: string } | null {
  const company = useActiveCompany();
  const { membership } = useTeam();
  if (company) return { id: company.id, name: company.name };
  if (membership?.role === "admin") return { id: membership.company_id, name: membership.company_name };
  return null;
}
