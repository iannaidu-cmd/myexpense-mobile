// Phase 2 (F13): loads the person's own records for the activity feed
// (lib/activityFeed.ts) and keeps when they last marked it all as read, on
// the phone. Read-only: nothing is written to the database.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { buildActivity, type ActivityItem } from "@/lib/activityFeed";
import type { SarsDate } from "@/lib/sarsDates";
import { supabase } from "@/lib/supabase";

/** How far back the feed goes. */
export const ACTIVITY_DAYS = 90;
/** Most rows read per source. */
const PER_SOURCE = 100;

const readKey = (userId: string) => `@myexpense:activity_read_at:${userId}`;

async function rows<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export const activityService = {
  load: async (userId: string, sarsDates: SarsDate[], now = new Date()): Promise<ActivityItem[]> => {
    const since = new Date(now.getTime() - ACTIVITY_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const [expenses, income, trips, logbookExports, taxPackExports] = await Promise.all([
      rows(
        supabase
          .from("expenses")
          .select("id, vendor, category, amount, created_at, storage_path, receipt_url, wear_and_tear_vehicle_id")
          .eq("user_id", userId)
          .is("company_id", null)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(PER_SOURCE),
      ),
      rows(
        supabase
          .from("income")
          .select("id, amount, description, source, created_at")
          .eq("user_id", userId)
          .is("company_id", null)
          .is("recoupment_vehicle_id", null)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(PER_SOURCE),
      ),
      rows(
        supabase
          .from("mileage_trips")
          .select("id, purpose, end_address, distance_km, created_at")
          .eq("user_id", userId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(PER_SOURCE),
      ),
      rows(
        supabase
          .from("logbook_export_log")
          .select("id, created_at")
          .eq("user_id", userId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(PER_SOURCE),
      ),
      rows(
        supabase
          .from("itr12_export_log")
          .select("id, created_at")
          .eq("user_id", userId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(PER_SOURCE),
      ),
    ]);
    return buildActivity({ expenses, income, trips, logbookExports, taxPackExports, sarsDates, now });
  },

  readAt: async (userId: string): Promise<Date | null> => {
    const v = await AsyncStorage.getItem(readKey(userId)).catch(() => null);
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  },

  markAllRead: async (userId: string, at = new Date()): Promise<void> => {
    await AsyncStorage.setItem(readKey(userId), at.toISOString());
  },
};
