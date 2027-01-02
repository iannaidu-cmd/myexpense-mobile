// Phase 2, F13: the activity feed is built only from real records.
import {
  buildActivity,
  filterActivity,
  groupActivity,
  groupLabel,
  isUnread,
  timeLabel,
  type ActivityInput,
} from "@/lib/activityFeed";
import type { SarsDate } from "@/lib/sarsDates";

const now = new Date(2026, 11, 31, 12, 0); // 31 Dec 2026, 12:00 local

const empty = (o: Partial<ActivityInput> = {}): ActivityInput => ({
  expenses: [],
  income: [],
  trips: [],
  logbookExports: [],
  taxPackExports: [],
  sarsDates: [],
  now,
  ...o,
});

const iso = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m, d, h, min).toISOString();

describe("buildActivity", () => {
  it("is empty for an account with no records", () => {
    expect(buildActivity(empty())).toEqual([]);
  });

  it("turns each record into one item, newest first", () => {
    const items = buildActivity(empty({
      expenses: [
        { id: "e1", vendor: "Hardware store", category: "Equipment & Tools", amount: 4600, created_at: iso(2026, 11, 31, 9, 41), storage_path: "r/1.jpg" },
        { id: "e2", vendor: "Fuel station", category: "Vehicle Expenses", amount: "850", created_at: iso(2026, 11, 29) },
        { id: "w", vendor: "Wear and tear", category: "Equipment & Tools", amount: 1000, created_at: iso(2026, 11, 30), wear_and_tear_vehicle_id: "v1" },
      ],
      income: [{ id: "i1", amount: 14500, description: "Invoice 214", source: "Client", created_at: iso(2026, 11, 30, 16, 20) }],
      trips: [{ id: "t1", purpose: "Client visit", end_address: null, distance_km: 24.6, created_at: iso(2026, 11, 31, 8, 15) }],
      logbookExports: [{ id: "l1", created_at: iso(2026, 11, 30, 11, 5) }],
      taxPackExports: [{ id: "x1", created_at: iso(2026, 10, 2) }],
    }));
    expect(items.map((a) => a.key)).toEqual(["expense:e1", "trip:t1", "income:i1", "logbook:l1", "expense:e2", "taxpack:x1"]);
    expect(items[0]).toMatchObject({ kind: "receipt", title: "Receipt scanned", subtitle: "Hardware store · Equipment & Tools", amount: 4600, route: "/expense-detail?id=e1" });
    expect(items[1]).toMatchObject({ title: "Trip logged", subtitle: "Client visit · 24.6 km", route: "/mileage-history" });
    expect(items[2]).toMatchObject({ title: "Income added", subtitle: "Invoice 214", route: "/income-detail?id=i1" });
    expect(items[4]).toMatchObject({ kind: "expense", title: "Expense added", amount: 850 });
  });

  it("shows a SARS date from 7 days before it is due, until the day", () => {
    const d = (id: string, date: Date): SarsDate => ({ id, kind: "payment", date, title: "2nd provisional tax payment", detail: "" });
    const items = buildActivity(empty({
      sarsDates: [
        d("soon", new Date(2027, 0, 5)),
        d("later", new Date(2027, 1, 26)),
        d("past", new Date(2026, 11, 20)),
        { id: "tbc", kind: "payment", date: null, title: "x", detail: "" },
      ],
    }));
    expect(items.map((a) => a.key)).toEqual(["sars:soon"]);
    expect(items[0].title).toBe("2nd provisional tax payment is due soon");
    expect(items[0].subtitle).toMatch(/^Due 5 Jan 2027$/);
    expect(items[0].at).toEqual(new Date(2026, 11, 29));
    expect(items[0].route).toBe("/sars-dates");
  });
});

describe("filters and read state", () => {
  const items = buildActivity(empty({
    expenses: [{ id: "e1", vendor: "A", category: "Rent", amount: 1, created_at: iso(2026, 11, 31, 9) }],
    income: [{ id: "i1", amount: 2, description: null, source: "Client", created_at: iso(2026, 11, 20) }],
    sarsDates: [{ id: "s", kind: "payment", date: new Date(2027, 0, 3), title: "Payment", detail: "" }],
  }));

  it("filters expenses and alerts", () => {
    expect(filterActivity(items, "Expenses", null).map((a) => a.kind)).toEqual(["expense"]);
    expect(filterActivity(items, "Alerts", null).map((a) => a.kind)).toEqual(["sars_date"]);
    expect(filterActivity(items, "All", null)).toHaveLength(3);
  });

  it("counts everything after the last mark-all-read as unread", () => {
    const readAt = new Date(2026, 11, 28);
    expect(filterActivity(items, "Unread", readAt).map((a) => a.key)).toEqual(["expense:e1"]);
    expect(isUnread(items[0], null)).toBe(true);
    expect(filterActivity(items, "Unread", now)).toEqual([]);
  });
});

describe("grouping", () => {
  it("labels today, yesterday, this week, then the month", () => {
    expect(groupLabel(new Date(2026, 11, 31, 8), now)).toBe("Today");
    expect(groupLabel(new Date(2026, 11, 30, 23), now)).toBe("Yesterday");
    expect(groupLabel(new Date(2026, 11, 26), now)).toBe("This week");
    expect(groupLabel(new Date(2026, 10, 2), now)).toMatch(/November 2026/);
  });

  it("shows the hour today and yesterday", () => {
    expect(timeLabel(new Date(2026, 11, 31, 9, 41), now)).toBe("09:41");
    expect(timeLabel(new Date(2026, 11, 30, 16, 20), now)).toBe("16:20");
  });

  it("keeps items in order under their heading", () => {
    const g = groupActivity(
      buildActivity(empty({
        income: [
          { id: "a", amount: 1, description: "A", source: "", created_at: iso(2026, 11, 31, 10) },
          { id: "b", amount: 1, description: "B", source: "", created_at: iso(2026, 11, 31, 8) },
          { id: "c", amount: 1, description: "C", source: "", created_at: iso(2026, 11, 30, 8) },
        ],
      })),
      now,
    );
    expect(g.map((x) => [x.label, x.items.length])).toEqual([["Today", 2], ["Yesterday", 1]]);
  });
});

describe("older items", () => {
  it("shows the day and month without a leading zero", () => {
    expect(timeLabel(new Date(2026, 10, 2), now)).toBe("2 Nov");
  });
});
