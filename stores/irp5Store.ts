import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { isEnabled } from "@/lib/featureFlags";
import { incomeService } from "@/services/incomeService";
import { irp5Service, type IRP5Row, type NewIRP5Row } from "@/services/irp5Service";
import { useAuthStore } from "@/stores/authStore";

// IRP5s live in one of two places:
//   * live builds: on the phone (AsyncStorage), exactly as before Phase 2;
//   * builds with phase2_employee: the irp5_certificates table, so PAYE isn't
//     lost on a new phone. The first load copies the phone's entries across
//     once, but only those whose income row belongs to the signed-in account
//     (a shared phone may hold someone else's).
const KEY = "@myexpense:irp5_v1";
const copiedKey = (userId: string) => `@myexpense:irp5_copied_to_db:${userId}`;

const genId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export interface IRP5Entry {
  id: string;
  employerName: string;
  certificateRef: string;
  taxYear: string;
  grossIncome: number;       // source code 3601
  payeDeducted: number;      // source code 4102
  uifDeducted: number;       // source code 4141
  pensionContributions: number; // source code 4001/4003
  incomeRecordId: string | null; // linked row in income table
  /** 3701, 3702 or 3703 (Phase 2 builds only). */
  travelAllowanceCode?: "3701" | "3702" | "3703" | null;
  travelAllowance?: number;
  /** Bonus, commission, other allowances and benefits (Phase 2 builds). */
  otherTaxable?: number;
  /** Company car benefit, 3802 (Phase 2 builds). */
  carBenefit?: number;
}

interface IRP5Store {
  entries: IRP5Entry[];
  isLoaded: boolean;
  /** The account the entries were loaded for (database mode). */
  loadedFor: string | null;
  load: () => Promise<void>;
  /** Loads again from the database, even if already loaded. */
  reload: () => Promise<void>;
  add: (entry: Omit<IRP5Entry, "id">) => Promise<IRP5Entry>;
  update: (id: string, updates: Partial<Omit<IRP5Entry, "id">>) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const inDatabase = () => isEnabled("phase2_employee");

async function persist(entries: IRP5Entry[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(entries));
}

async function readLocal(): Promise<IRP5Entry[]> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? JSON.parse(raw) : [];
}

function fromRow(r: IRP5Row): IRP5Entry {
  return {
    id: r.id,
    employerName: r.employer_name,
    certificateRef: r.certificate_ref ?? "",
    taxYear: r.tax_year,
    grossIncome: r.gross_income,
    payeDeducted: r.paye,
    uifDeducted: r.uif,
    pensionContributions: r.pension,
    incomeRecordId: r.income_id,
    travelAllowanceCode: r.travel_allowance_code,
    travelAllowance: r.travel_allowance,
    otherTaxable: r.other_taxable ?? 0,
    carBenefit: r.car_benefit ?? 0,
  };
}

function toRow(e: Omit<IRP5Entry, "id">): NewIRP5Row {
  return {
    tax_year: e.taxYear,
    employer_name: e.employerName,
    certificate_ref: e.certificateRef || null,
    gross_income: e.grossIncome,
    paye: e.payeDeducted,
    uif: e.uifDeducted,
    pension: e.pensionContributions,
    travel_allowance_code: e.travelAllowanceCode ?? null,
    travel_allowance: e.travelAllowanceCode ? e.travelAllowance ?? 0 : 0,
    income_id: e.incomeRecordId,
    other_taxable: e.otherTaxable ?? 0,
    car_benefit: e.carBenefit ?? 0,
  };
}

function toRowUpdates(u: Partial<Omit<IRP5Entry, "id">>): Partial<NewIRP5Row> {
  const out: Partial<NewIRP5Row> = {};
  if (u.taxYear !== undefined) out.tax_year = u.taxYear;
  if (u.employerName !== undefined) out.employer_name = u.employerName;
  if (u.certificateRef !== undefined) out.certificate_ref = u.certificateRef || null;
  if (u.grossIncome !== undefined) out.gross_income = u.grossIncome;
  if (u.payeDeducted !== undefined) out.paye = u.payeDeducted;
  if (u.uifDeducted !== undefined) out.uif = u.uifDeducted;
  if (u.pensionContributions !== undefined) out.pension = u.pensionContributions;
  if (u.incomeRecordId !== undefined) out.income_id = u.incomeRecordId;
  if (u.travelAllowanceCode !== undefined) out.travel_allowance_code = u.travelAllowanceCode ?? null;
  if (u.travelAllowance !== undefined) out.travel_allowance = u.travelAllowance;
  if (u.otherTaxable !== undefined) out.other_taxable = u.otherTaxable;
  if (u.carBenefit !== undefined) out.car_benefit = u.carBenefit;
  return out;
}

/** Copies this account's phone-only IRP5s into the database, once. */
async function copyLocalToDatabase(userId: string): Promise<void> {
  if (await AsyncStorage.getItem(copiedKey(userId))) return;
  const local = await readLocal();
  if (local.length > 0) {
    const ownIncomeIds = new Set((await incomeService.getIncome(userId)).map((i) => i.id));
    const mine = local.filter((e) => e.incomeRecordId && ownIncomeIds.has(e.incomeRecordId));
    await irp5Service.insertMany(userId, mine.map((e) => toRow(e)));
  }
  await AsyncStorage.setItem(copiedKey(userId), new Date().toISOString());
}

export function irp5TotalPAYE(entries: IRP5Entry[], taxYear?: string): number {
  const filtered = taxYear ? entries.filter((e) => e.taxYear === taxYear) : entries;
  return filtered.reduce((s, e) => s + e.payeDeducted, 0);
}

export function irp5TotalGross(entries: IRP5Entry[], taxYear?: string): number {
  const filtered = taxYear ? entries.filter((e) => e.taxYear === taxYear) : entries;
  return filtered.reduce((s, e) => s + e.grossIncome, 0);
}

export const useIRP5Store = create<IRP5Store>((set, get) => ({
  entries: [],
  isLoaded: false,
  loadedFor: null,

  load: async () => {
    if (inDatabase()) {
      const userId = useAuthStore.getState().user?.id ?? null;
      if (get().isLoaded && get().loadedFor === userId) return;
      await get().reload();
      return;
    }
    if (get().isLoaded) return;
    try {
      set({ entries: await readLocal(), isLoaded: true });
    } catch {
      set({ isLoaded: true });
    }
  },

  reload: async () => {
    if (!inDatabase()) {
      set({ isLoaded: false });
      return get().load();
    }
    const userId = useAuthStore.getState().user?.id ?? null;
    if (!userId) {
      set({ entries: [], isLoaded: true, loadedFor: null });
      return;
    }
    try {
      await copyLocalToDatabase(userId).catch(() => {});
      const rows = await irp5Service.list(userId);
      set({ entries: rows.map(fromRow), isLoaded: true, loadedFor: userId });
    } catch {
      // Offline: keep what is on screen and try again next time.
      set({ isLoaded: get().loadedFor === userId });
    }
  },

  add: async (entry) => {
    if (inDatabase()) {
      const userId = useAuthStore.getState().user?.id;
      if (!userId) throw new Error("Not signed in");
      const saved = fromRow(await irp5Service.insert(userId, toRow(entry)));
      set({ entries: [...get().entries, saved] });
      return saved;
    }
    const newEntry: IRP5Entry = { ...entry, id: genId() };
    const next = [...get().entries, newEntry];
    await persist(next);
    set({ entries: next });
    return newEntry;
  },

  update: async (id, updates) => {
    if (inDatabase()) {
      const userId = useAuthStore.getState().user?.id;
      if (!userId) throw new Error("Not signed in");
      await irp5Service.update(userId, id, toRowUpdates(updates));
    }
    const next = get().entries.map((e) => (e.id === id ? { ...e, ...updates } : e));
    if (!inDatabase()) await persist(next);
    set({ entries: next });
  },

  remove: async (id) => {
    if (inDatabase()) {
      const userId = useAuthStore.getState().user?.id;
      if (!userId) throw new Error("Not signed in");
      await irp5Service.remove(userId, id);
    }
    const next = get().entries.filter((e) => e.id !== id);
    if (!inDatabase()) await persist(next);
    set({ entries: next });
  },
}));
