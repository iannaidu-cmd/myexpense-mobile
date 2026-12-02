// Annual plan expiry notice: Consumer Protection Act section 14(2)(c).
//
// "Not more than 80 and not less than 40 business days before the expiry
// date" of a fixed-term agreement, the supplier must tell the consumer in
// writing that it is ending, any material changes if it renews, and their
// options. Promised in section 8 of the Terms of service (v2).
//
// Pure functions only (no Deno, no Supabase) so Jest can test them:
// __tests__/supabase/renewalReminder.test.ts. Used by
// supabase/functions/annual-renewal-reminder.

/** Notice window, in business days before the plan's end date. */
export const NOTICE_MAX_BUSINESS_DAYS = 80;
export const NOTICE_MIN_BUSINESS_DAYS = 40;

/** The annual price stated in the Terms of service. Update it here (and in
 *  the terms) if the price changes: the notice must state the renewal price. */
export const ANNUAL_PRICE = "R1,099.00";

const COMPANY_LINE =
  "MyExpense (Pty) Ltd · Reg. No. 2026/140774/07 · 13 The Bend, Pinelands, 7405, Cape Town · 078 870 4905";
const CONTACT_EMAIL = "hello@myexpense.co.za";
const TERMS_URL = "https://www.myexpense.co.za/terms";

/** One-off public holidays declared by the President (for example election
 *  days), as YYYY-MM-DD. The fixed and Easter holidays are worked out below. */
export const EXTRA_PUBLIC_HOLIDAYS: string[] = [];

// ── Dates (all as YYYY-MM-DD in South African time, no time zones) ──────────

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDays(date: string, days: number): string {
  const t = parse(date);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** The calendar date in South Africa (UTC+2, no daylight saving) of a moment. */
export function saDate(at: Date | string): string {
  const ms = new Date(at).getTime() + 2 * 3_600_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Easter Sunday (Gregorian), anonymous Gregorian algorithm. */
function easterSunday(year: number): string {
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
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

const holidayCache = new Map<number, Set<string>>();

/** South African public holidays for a year (Public Holidays Act 36 of 1994):
 *  the fixed days, Good Friday and Family Day, plus the Monday after any
 *  holiday that falls on a Sunday. */
export function publicHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const fixed: [number, number][] = [
    [1, 1], [3, 21], [4, 27], [5, 1], [6, 16], [8, 9], [9, 24], [12, 16], [12, 25], [12, 26],
  ];
  const days = new Set<string>(fixed.map(([m, d]) => ymd(year, m, d)));
  const easter = easterSunday(year);
  days.add(addDays(easter, -2)); // Good Friday
  days.add(addDays(easter, 1)); // Family Day
  for (const day of [...days]) {
    if (parse(day).getUTCDay() === 0) days.add(addDays(day, 1));
  }
  for (const day of EXTRA_PUBLIC_HOLIDAYS) if (day.startsWith(`${year}-`)) days.add(day);
  holidayCache.set(year, days);
  return days;
}

export function isBusinessDay(date: string): boolean {
  const dow = parse(date).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !publicHolidays(Number(date.slice(0, 4))).has(date);
}

/** Business days from `from` to `to`, counted the way the CPA (s2(5)) says:
 *  exclude the first day, include the last, skip weekends and public holidays.
 *  0 if `to` is not after `from`. */
export function businessDaysBetween(from: string, to: string): number {
  if (to <= from) return 0;
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    if (isBusinessDay(d)) n++;
  }
  return n;
}

/** True while today is inside the 40 to 80 business-day notice window. */
export function inNoticeWindow(today: string, planEnds: string): boolean {
  const n = businessDaysBetween(today, planEnds);
  return n >= NOTICE_MIN_BUSINESS_DAYS && n <= NOTICE_MAX_BUSINESS_DAYS;
}

// ── The notice ─────────────────────────────────────────────────────────────

export type Store = "APP_STORE" | "PLAY_STORE" | string | null | undefined;

export type NoticeInput = {
  /** YYYY-MM-DD in South African time. */
  planEnds: string;
  /** false when the subscriber has turned off automatic renewal; null if unknown. */
  willRenew: boolean | null | undefined;
  store: Store;
  fullName?: string | null;
};

export type Notice = { subject: string; text: string; html: string };

export function formatDate(date: string): string {
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${months[m - 1]} ${y}`;
}

function storeName(store: Store): string {
  if (store === "PLAY_STORE") return "Google Play";
  if (store === "APP_STORE") return "the App Store";
  return "Google Play or the App Store";
}

function whereToCancel(store: Store): string {
  if (store === "PLAY_STORE") return "in Google Play (Payments and subscriptions, then Subscriptions)";
  if (store === "APP_STORE") return "in your iPhone or iPad Settings (tap your name, then Subscriptions)";
  return "in Google Play (Payments and subscriptions) or in your App Store settings (Settings, your name, Subscriptions)";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // Keep "Me > Subscription" and the phone number on one line.
    .replace(/Me &gt; Subscription/g, "Me&nbsp;&gt;&nbsp;Subscription")
    .replace(/078 870 4905/g, "078&nbsp;870&nbsp;4905");
}

export function buildNotice(input: NoticeInput): Notice {
  const ends = formatDate(input.planEnds);
  const first = input.fullName?.trim().split(/\s+/)[0];
  const greeting = `Hi ${first || "there"},`;
  const renewalOff = input.willRenew === false;

  const intro = [`Your MyExpense Pro annual plan ends on ${ends}.`];
  if (renewalOff) {
    intro.push(
      "You have turned off automatic renewal, so it will not renew. You keep Pro until that date. " +
        "Your account then moves to the free plan, and your records stay in the app.",
    );
  } else {
    intro.push(
      `Unless you cancel, it renews automatically on that date for another year at ${ANNUAL_PRICE}, ` +
        `charged by ${storeName(input.store)}. Nothing else about the plan changes when it renews.`,
    );
  }

  const choices: string[] = renewalOff
    ? [
        `Keep Pro: turn renewal back on ${whereToCancel(input.store)} before ${ends}.`,
        "Let it end: do nothing.",
        `End it sooner: email ${CONTACT_EMAIL}. Your plan ends 20 business days after we get your email, and we refund the full months left after that.`,
      ]
    : [
        "Keep Pro: do nothing.",
        `Stop it renewing: cancel ${whereToCancel(input.store)}. You keep Pro until ${ends} and are not charged again. In the app, Me > Subscription takes you there.`,
        `End it sooner: email ${CONTACT_EMAIL}. Your plan ends 20 business days after we get your email, and we refund the full months left after that.`,
        "If it renews and you did not want it to, email us and we will refund the full months you have not used.",
      ];

  const why =
    "We send this reminder because the Consumer Protection Act requires us to tell you before a fixed-term plan ends. " +
    `Our terms of service: ${TERMS_URL}`;

  const subject = `Your MyExpense Pro annual plan ends on ${ends}`;

  const text = [
    greeting,
    "",
    ...intro.flatMap((p) => [p, ""]),
    "Your choices:",
    ...choices.map((c) => `- ${c}`),
    "",
    `Questions? Reply to this email or write to ${CONTACT_EMAIL}.`,
    "",
    why,
    "",
    COMPANY_LINE,
  ].join("\n");

  const p = (s: string) => `<p style="margin:0 0 14px">${escapeHtml(s)}</p>`;
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1d1c2b;max-width:560px">`,
    p(greeting),
    ...intro.map(p),
    `<p style="margin:0 0 6px"><strong>Your choices</strong></p>`,
    `<ul style="margin:0 0 14px;padding-left:20px">`,
    ...choices.map((c) => `<li style="margin:0 0 6px">${escapeHtml(c)}</li>`),
    `</ul>`,
    p(`Questions? Reply to this email or write to ${CONTACT_EMAIL}.`),
    `<p style="margin:0 0 14px;font-size:13px;color:#5c5a74">${escapeHtml(why)}</p>`,
    `<p style="margin:0;font-size:12px;color:#5c5a74">${escapeHtml(COMPANY_LINE)}</p>`,
    `</div>`,
  ].join("\n");

  return { subject, text, html };
}
