// ─── Activity feed (Phase 2, F13) ─────────────────────────────────────────────
// Recent activity built only from the person's own records: receipts
// scanned and expenses added, income added, trips logged, logbook and tax
// pack downloads, and SARS dates coming up. Newest first. Nothing is
// invented: an empty account shows the empty state.
// Pure functions; unit tested in __tests__/activityFeed.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

import type { SarsDate } from "@/lib/sarsDates";

export type ActivityKind = "receipt" | "expense" | "income" | "trip" | "logbook_export" | "tax_pack_export" | "sars_date";

export interface ActivityItem {
  /** Unique across kinds, e.g. "expense:<id>". */
  key: string;
  kind: ActivityKind;
  title: string;
  subtitle: string;
  /** Rand amount, shown for expenses and income. */
  amount?: number;
  /** When it happened (or, for a SARS date, when it became due soon). */
  at: Date;
  /** Screen it opens. */
  route: string;
}

export interface ActivityInput {
  expenses: {
    id: string;
    vendor: string | null;
    category: string | null;
    amount: number | string;
    created_at: string;
    storage_path?: string | null;
    receipt_url?: string | null;
    wear_and_tear_vehicle_id?: string | null;
  }[];
  income: { id: string; amount: number | string; description: string | null; source: string | null; created_at: string }[];
  trips: { id: string; purpose: string | null; end_address: string | null; distance_km: number | string | null; created_at: string }[];
  logbookExports: { id: string; created_at: string }[];
  taxPackExports: { id: string; created_at: string }[];
  sarsDates: SarsDate[];
  now: Date;
}

/** A SARS date shows in the feed this many days before it is due, the same
 *  as the "Remind me 7 days before" reminder. */
export const SARS_DATE_LEAD_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;
const kmText = (n: number) => `${Math.round(n * 10) / 10} km`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "5 Jan 2027" (the en-ZA locale gives "05 Jan 2027"). */
const shortDate = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

export function buildActivity(input: ActivityInput): ActivityItem[] {
  const items: ActivityItem[] = [];

  for (const e of input.expenses) {
    // The yearly vehicle wear-and-tear row is made by the app, not the person.
    if (e.wear_and_tear_vehicle_id) continue;
    const scanned = !!(e.storage_path || e.receipt_url);
    items.push({
      key: `expense:${e.id}`,
      kind: scanned ? "receipt" : "expense",
      title: scanned ? "Receipt scanned" : "Expense added",
      subtitle: [e.vendor?.trim(), e.category?.trim()].filter(Boolean).join(" · ") || "Expense",
      amount: Number(e.amount),
      at: new Date(e.created_at),
      route: `/expense-detail?id=${e.id}`,
    });
  }

  for (const i of input.income) {
    items.push({
      key: `income:${i.id}`,
      kind: "income",
      title: "Income added",
      subtitle: i.description?.trim() || i.source?.trim() || "Income",
      amount: Number(i.amount),
      at: new Date(i.created_at),
      route: `/income-detail?id=${i.id}`,
    });
  }

  for (const t of input.trips) {
    const km = Number(t.distance_km ?? 0);
    const where = t.purpose?.trim() || t.end_address?.trim() || "";
    items.push({
      key: `trip:${t.id}`,
      kind: "trip",
      title: "Trip logged",
      subtitle: [where, km > 0 ? kmText(km) : ""].filter(Boolean).join(" · ") || "Trip",
      at: new Date(t.created_at),
      route: "/mileage-history",
    });
  }

  for (const x of input.logbookExports) {
    items.push({
      key: `logbook:${x.id}`,
      kind: "logbook_export",
      title: "Logbook exported",
      subtitle: "Travel logbook download",
      at: new Date(x.created_at),
      route: "/mileage-history",
    });
  }

  for (const x of input.taxPackExports) {
    items.push({
      key: `taxpack:${x.id}`,
      kind: "tax_pack_export",
      title: "Tax pack exported",
      subtitle: "ITR12 tax pack download",
      at: new Date(x.created_at),
      route: "/itr12-export-setup",
    });
  }

  // SARS dates due within the lead time, from when they became due soon.
  const today = new Date(input.now.getFullYear(), input.now.getMonth(), input.now.getDate());
  for (const d of input.sarsDates) {
    if (!d.date) continue;
    const due = new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate());
    if (due < today) continue;
    const from = new Date(due.getTime() - SARS_DATE_LEAD_DAYS * DAY);
    if (from > input.now) continue;
    items.push({
      key: `sars:${d.id}`,
      kind: "sars_date",
      title: `${d.title} is due soon`,
      subtitle: `Due ${shortDate(due)}`,
      at: from,
      route: "/sars-dates",
    });
  }

  return items
    .filter((a) => !Number.isNaN(a.at.getTime()) && a.at <= input.now)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export type ActivityFilter = "All" | "Unread" | "Expenses" | "Alerts";

export function isUnread(a: ActivityItem, readAt: Date | null): boolean {
  return !readAt || a.at > readAt;
}

export function filterActivity(items: ActivityItem[], filter: ActivityFilter, readAt: Date | null): ActivityItem[] {
  if (filter === "Unread") return items.filter((a) => isUnread(a, readAt));
  if (filter === "Expenses") return items.filter((a) => a.kind === "receipt" || a.kind === "expense");
  if (filter === "Alerts") return items.filter((a) => a.kind === "sars_date");
  return items;
}

/** Group heading: Today, Yesterday, This week, then the month and year. */
export function groupLabel(at: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(at)) / DAY);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "This week";
  return at.toLocaleDateString("en-ZA", { month: "long", year: "numeric" });
}

/** Time beside an item: the hour today and yesterday, otherwise the day. */
export function timeLabel(at: Date, now: Date): string {
  const g = groupLabel(at, now);
  if (g === "Today" || g === "Yesterday") {
    return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  }
  if (g === "This week") return at.toLocaleDateString("en-ZA", { weekday: "short" });
  return `${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

export function groupActivity(items: ActivityItem[], now: Date): { label: string; items: ActivityItem[] }[] {
  const groups: { label: string; items: ActivityItem[] }[] = [];
  for (const a of items) {
    const label = groupLabel(a.at, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(a);
    else groups.push({ label, items: [a] });
  }
  return groups;
}
