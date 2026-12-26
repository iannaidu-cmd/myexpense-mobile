// ─── South African public holidays ────────────────────────────────────────────
// Public Holidays Act 36 of 1994: twelve holidays a year, and when one falls
// on a Sunday the Monday after it is a public holiday too.
//
// Worked out for any year (Good Friday and Family Day from the Easter date),
// so the list never runs out. Holidays the President declares for a single
// year (election days, for example) go in EXTRA_HOLIDAYS once gazetted.
//
// Source: Public Holidays Act 36 of 1994, s1 and s2(1); gov.za "Public
// holidays", checked 10 Dec 2026.
// ─────────────────────────────────────────────────────────────────────────────

/** One-off holidays declared under s2A of the Act, as "YYYY-MM-DD". */
export const EXTRA_HOLIDAYS: string[] = [];

const FIXED: [month: number, day: number][] = [
  [0, 1], // New Year's Day
  [2, 21], // Human Rights Day
  [3, 27], // Freedom Day
  [4, 1], // Workers' Day
  [5, 16], // Youth Day
  [7, 9], // National Women's Day
  [8, 24], // Heritage Day
  [11, 16], // Day of Reconciliation
  [11, 25], // Christmas Day
  [11, 26], // Day of Goodwill
];

/** Easter Sunday (Gregorian), anonymous computus. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const cache = new Map<number, Set<string>>();

/** Every public holiday in `year`, as "YYYY-MM-DD". */
export function publicHolidays(year: number): Set<string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const days: Date[] = FIXED.map(([m, d]) => new Date(year, m, d));
  const easter = easterSunday(year);
  days.push(new Date(year, easter.getMonth(), easter.getDate() - 2)); // Good Friday
  days.push(new Date(year, easter.getMonth(), easter.getDate() + 1)); // Family Day
  const out = new Set<string>();
  for (const d of days) {
    out.add(isoDay(d));
    // s2(1): a holiday on a Sunday makes the Monday a holiday.
    if (d.getDay() === 0) out.add(isoDay(new Date(year, d.getMonth(), d.getDate() + 1)));
  }
  for (const x of EXTRA_HOLIDAYS) if (x.startsWith(`${year}-`)) out.add(x);
  cache.set(year, out);
  return out;
}

export function isBusinessDay(d: Date): boolean {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !publicHolidays(d.getFullYear()).has(isoDay(d));
}

/** `d` if it's a business day, otherwise the last business day before it.
 *  SARS: a payment or return due on a weekend or public holiday is due on
 *  the last business day before it. */
export function lastBusinessDayOnOrBefore(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  while (!isBusinessDay(out)) out.setDate(out.getDate() - 1);
  return out;
}
