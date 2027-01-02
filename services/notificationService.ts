import { supabase } from "@/lib/supabase";
import {
  GENERIC_WEEKLY_CONTENT,
  upcomingMondays,
  weeklyReminderId,
  WeeklySummaryContent,
  weeklySummaryContent,
  WeeklySummaryFigures,
} from "@/lib/weeklySummary";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { isEnabled } from "@/lib/featureFlags";
import { filingSeason, fmtDayMonth, fmtShortDate, nextProvisionalDeadline, type SarsDate } from "@/lib/sarsDates";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(): Promise<string | null> {
  if (Platform.OS === "web") return null;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;

  if (existing !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") return null;

  const token = await Notifications.getExpoPushTokenAsync();
  return token.data;
}

export async function savePushToken(userId: string, token: string): Promise<void> {
  await supabase.from("profiles").update({ push_token: token }).eq("id", userId);
}

// Cancel-then-reschedule with the same identifier races on Android: this app
// relaunches its JS often (OEM battery managers kill it), and each relaunch
// re-runs the scheduling calls in _layout.tsx. If the cancel of a recurring
// (WEEKLY/MONTHLY) trigger hasn't fully cleared the underlying system alarm
// before the reschedule lands, both the old and new alarm can end up firing,
// producing duplicate notifications with identical content. Checking whether
// the identifier is already scheduled — instead of always cancel+reschedule —
// sidesteps that race entirely: repeat calls become no-ops once it's set.
async function isAlreadyScheduled(identifier: string): Promise<boolean> {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  return existing.some((n) => n.identifier === identifier);
}

// One-time cleanup for installs that hit the cancel/reschedule race above
// before isAlreadyScheduled existed. When that race fires, the OS ends up
// with two live alarms for the same identifier, but getAllScheduledNotificationsAsync
// (and therefore isAlreadyScheduled) only ever surfaces the most recently
// registered one — so the orphaned duplicate is invisible to the guard above
// and fires forever alongside the tracked one. cancelAllScheduledNotificationsAsync
// clears every OS-level alarm regardless of whether Expo still knows about
// it, which actually removes the orphan. Gated to run once per install so it
// doesn't itself re-trigger the same race on every relaunch.
//
// v2 also clears reminders scheduled with the old wording, since the
// isAlreadyScheduled guard would otherwise keep them forever.
const DEDUP_RESET_KEY = "@myexpense:notif_dedup_reset_v2";

export async function resetDuplicateNotificationsOnce(): Promise<void> {
  const alreadyReset = await AsyncStorage.getItem(DEDUP_RESET_KEY);
  if (alreadyReset) return;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await AsyncStorage.setItem(DEDUP_RESET_KEY, "1");
}

// ─── User preferences (Me > Notifications) ───────────────────────────────────
// Stored on the device. Every scheduling path reads these, so a reminder the
// user switched off is never put back on the next app open.
export const NOTIFICATION_PREFS_KEY = "mx_notification_prefs";

export interface NotificationPrefs {
  weeklyReminder: boolean;
  sarsDeadlines: boolean;
  receiptReminders: boolean;
  monthlyReport: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  weeklyReminder: true,
  sarsDeadlines: true,
  receiptReminders: true,
  monthlyReport: true,
};

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  try {
    const raw = await AsyncStorage.getItem(NOTIFICATION_PREFS_KEY);
    return raw ? { ...DEFAULT_NOTIFICATION_PREFS, ...JSON.parse(raw) } : DEFAULT_NOTIFICATION_PREFS;
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export async function saveNotificationPrefs(prefs: NotificationPrefs): Promise<void> {
  await AsyncStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(prefs));
}

/** Schedules the reminders the user has switched on and cancels the rest.
 *  Safe to call on every app open: scheduling is a no-op once set. */
export async function syncScheduledReminders(): Promise<void> {
  const prefs = await getNotificationPrefs();
  await (prefs.weeklyReminder ? scheduleWeeklyExpenseReminder() : cancelWeeklyExpenseReminder());
  await (prefs.monthlyReport ? scheduleMonthlyReportReminder() : cancelMonthlyReportReminder());
  await (prefs.sarsDeadlines ? scheduleSARSDeadlineReminders() : cancelSARSDeadlineReminders());
  if (!prefs.receiptReminders) await cancelAllReceiptReminders();
}

// ─── Weekly summary (Me > Notifications > Weekly reminder) ──────────────────
// Each Monday at 09:00, what the user has logged so far this tax year (see
// lib/weeklySummary.ts). The text changes as they log things, so instead of
// one WEEKLY trigger (which would need the cancel-then-reschedule that races
// on Android, see isAlreadyScheduled) it's one dated reminder per Monday for
// the next few weeks. Each Monday has its own identifier, and scheduling an
// existing identifier replaces it, so new figures never need a cancel first.
// The window rolls forward on every app open. Someone who stops opening the
// app gets WEEKS_SCHEDULED_AHEAD more reminders, then none.
const LEGACY_WEEKLY_ID = "weekly-expense-reminder";
const WEEKLY_PREFIX = "weekly-summary-";
const WEEKLY_CONTENT_KEY = "@myexpense:weekly_summary_content";
const WEEKS_SCHEDULED_AHEAD = 4;

async function storedWeeklyContent(): Promise<WeeklySummaryContent> {
  try {
    const raw = await AsyncStorage.getItem(WEEKLY_CONTENT_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return GENERIC_WEEKLY_CONTENT;
}

export async function scheduleWeeklyExpenseReminder(): Promise<void> {
  // The old recurring reminder is never rescheduled, so cancelling it can't
  // race. A no-op once it's gone.
  await Notifications.cancelScheduledNotificationAsync(LEGACY_WEEKLY_ID).catch(() => {});

  const content = await storedWeeklyContent();
  const mondays = upcomingMondays(WEEKS_SCHEDULED_AHEAD);
  const wanted = new Set(mondays.map(weeklyReminderId));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const current = new Set<string>();

  for (const n of scheduled) {
    if (!n.identifier.startsWith(WEEKLY_PREFIX)) continue;
    if (!wanted.has(n.identifier)) {
      await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
    } else if (n.content.title === content.title && n.content.body === content.body) {
      current.add(n.identifier);
    }
  }

  for (const date of mondays) {
    const identifier = weeklyReminderId(date);
    if (current.has(identifier)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { ...content, data: { route: "/(tabs)" } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  }
}

/** Called with the figures Home just loaded. Only touches the schedule when
 *  the text changes, and never throws: Home must not fail over a reminder. */
export async function updateWeeklySummary(figures: WeeklySummaryFigures): Promise<void> {
  try {
    const next = weeklySummaryContent(figures);
    const prev = await storedWeeklyContent();
    if (prev.title === next.title && prev.body === next.body) return;
    await AsyncStorage.setItem(WEEKLY_CONTENT_KEY, JSON.stringify(next));
    if ((await getNotificationPrefs()).weeklyReminder) await scheduleWeeklyExpenseReminder();
  } catch (e) {
    console.warn("Weekly summary not updated:", e);
  }
}

export async function scheduleMonthlyReportReminder(): Promise<void> {
  if (await isAlreadyScheduled("monthly-report-reminder")) return;
  await Notifications.scheduleNotificationAsync({
    identifier: "monthly-report-reminder",
    content: {
      title: "Time to check last month",
      body: "Look over last month's expenses and see what you can claim back from SARS.",
      data: { route: "/(tabs)/reports" },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
      day: 1,
      hour: 8,
      minute: 0,
    },
  });
}

export async function scheduleSARSDeadlineReminders(): Promise<void> {
  const now = new Date();
  const season = filingSeason(now.getFullYear(), 8);
  const provisionalDeadline = nextProvisionalDeadline(now);
  provisionalDeadline.setHours(8, 0, 0, 0);

  // Auto-assessment notices start first; eFiling then opens for everyone else
  // (manual submission, non-provisional and provisional). Both
  // fire ON the day, not early, since the message says "opens/starts today".
  const autoAssessmentStartDate = season.autoAssessmentStarts;
  if (autoAssessmentStartDate > now && !(await isAlreadyScheduled("sars-auto-assessment-start"))) {
    await Notifications.scheduleNotificationAsync({
      identifier: "sars-auto-assessment-start",
      content: {
        title: "SARS filing season starts today",
        body: "SARS starts sending auto-assessments today. Check your SMS and email in case you get one.",
        data: { route: "/itr12-export-setup" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: autoAssessmentStartDate,
      },
    });
  }

  const efilingOpenDate = season.eFilingOpens;
  if (efilingOpenDate > now && !(await isAlreadyScheduled("sars-efiling-open"))) {
    await Notifications.scheduleNotificationAsync({
      identifier: "sars-efiling-open",
      content: {
        title: "SARS eFiling opens today",
        body: "You can now file your tax return. Start getting your expenses ready.",
        data: { route: "/itr12-export-setup" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: efilingOpenDate,
      },
    });
  }

  // Deadline reminders fire 1 week before the actual deadline at 08:00.
  const deadlines = [
    {
      id: "sars-nonprovisional-deadline",
      date: season.nonProvisionalDeadline,
      body: `The last day to file your tax return is ${fmtDayMonth(season.nonProvisionalDeadline)}. Get your expenses ready now.`,
    },
    {
      // Next provisional and trusts deadline (this January or next).
      id: "sars-provisional-deadline",
      date: provisionalDeadline,
      body: `If you pay provisional tax, the last day to file your tax return is ${fmtDayMonth(provisionalDeadline)}.`,
    },
  ];

  // Phase 2: deadline reminders come from the person's own SARS dates list
  // instead (scheduleSarsDateReminders), so these two would double up.
  if (isEnabled("phase2_roles")) return;

  for (const { id, date, body } of deadlines) {
    const reminderDate = new Date(date.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (reminderDate > now && !(await isAlreadyScheduled(id))) {
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: {
          title: "SARS deadline in one week",
          body,
          data: { route: "/itr12-export-setup" },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: reminderDate,
        },
      });
    }
  }
}

export async function cancelWeeklyExpenseReminder(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(LEGACY_WEEKLY_ID).catch(() => {});
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(WEEKLY_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

export async function cancelMonthlyReportReminder(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("monthly-report-reminder").catch(() => {});
}

export async function cancelSARSDeadlineReminders(): Promise<void> {
  await Promise.all([
    Notifications.cancelScheduledNotificationAsync("sars-auto-assessment-start"),
    Notifications.cancelScheduledNotificationAsync("sars-efiling-open"),
    Notifications.cancelScheduledNotificationAsync("sars-nonprovisional-deadline"),
    Notifications.cancelScheduledNotificationAsync("sars-provisional-deadline"),
  ]).catch(() => {});
  await scheduleSarsDateReminders([]);
}

// ─── SARS dates reminders (Phase 2, F14 "Remind me 7 days before") ───────────
// One reminder per date in the person's SARS dates list (lib/sarsDates.ts),
// 7 days before it at 08:00. Called with the list Home or the SARS dates
// screen just worked out; reminders for dates no longer on it are cancelled.
// Pass [] to cancel them all.
const SARS_DATE_PREFIX = "sars-date-";

export async function scheduleSarsDateReminders(dates: SarsDate[]): Promise<void> {
  try {
    const now = Date.now();
    const wanted = new Map<string, SarsDate>();
    for (const d of dates) {
      if (!d.date) continue;
      const at = new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate() - 7, 8, 0, 0);
      if (at.getTime() > now) wanted.set(SARS_DATE_PREFIX + d.id, d);
    }
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const have = new Set(scheduled.map((n) => n.identifier).filter((id) => id.startsWith(SARS_DATE_PREFIX)));
    await Promise.all(
      [...have].filter((id) => !wanted.has(id)).map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );
    for (const [identifier, d] of wanted) {
      if (have.has(identifier)) continue;
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: "SARS date in one week",
          body: `${d.title}: ${fmtShortDate(d.date!)}.`,
          data: { route: "/sars-dates" },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(d.date!.getFullYear(), d.date!.getMonth(), d.date!.getDate() - 7, 8, 0, 0),
        },
      });
    }
  } catch (e) {
    console.warn("SARS date reminders not scheduled:", e);
  }
}

// ─── Receipt reminders ───────────────────────────────────────────────────────
// One nudge 24 hours after a business expense is saved without a receipt.
// Never throws: a reminder failing must not fail the save that triggered it.
const RECEIPT_REMINDER_DELAY_SECONDS = 24 * 60 * 60;
const RECEIPT_PREFIX = "receipt-";
const BANK_IMPORT_RECEIPT_ID = `${RECEIPT_PREFIX}bank-import`;

export async function scheduleReceiptReminder(
  expenseId: string,
  vendorName: string,
  amount: number,
): Promise<void> {
  try {
    if (!(await getNotificationPrefs()).receiptReminders) return;
    const rands = amount.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    await Notifications.scheduleNotificationAsync({
      identifier: `${RECEIPT_PREFIX}${expenseId}`,
      content: {
        title: "Add your receipt",
        body: `Add the receipt for ${vendorName} (R ${rands}). Keeping it helps if SARS asks for proof.`,
        data: { route: `/expense-detail?id=${expenseId}` },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: RECEIPT_REMINDER_DELAY_SECONDS,
        repeats: false,
      },
    });
  } catch (e) {
    console.warn("Receipt reminder not scheduled:", e);
  }
}

/** One grouped reminder for a bank import, instead of one per row. A later
 *  import replaces it, with that import's count. */
export async function scheduleBankImportReceiptReminder(count: number): Promise<void> {
  if (count <= 0) return;
  try {
    if (!(await getNotificationPrefs()).receiptReminders) return;
    await Notifications.cancelScheduledNotificationAsync(BANK_IMPORT_RECEIPT_ID).catch(() => {});
    await Notifications.scheduleNotificationAsync({
      identifier: BANK_IMPORT_RECEIPT_ID,
      content: {
        title: "Add receipts for your imported expenses",
        body: `You imported ${count} business ${count === 1 ? "expense" : "expenses"} from your bank statement. Add the receipts in case SARS asks for proof.`,
        data: { route: "/expense-history" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: RECEIPT_REMINDER_DELAY_SECONDS,
        repeats: false,
      },
    });
  } catch (e) {
    console.warn("Bank import receipt reminder not scheduled:", e);
  }
}

export async function cancelReceiptReminder(expenseId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(`${RECEIPT_PREFIX}${expenseId}`);
}

/** For deletes. Never throws. */
export async function cancelReceiptReminders(expenseIds: string[]): Promise<void> {
  await Promise.all(expenseIds.map((id) => cancelReceiptReminder(id).catch(() => {})));
}

export async function cancelAllReceiptReminders(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(RECEIPT_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

/** "granted", "denied" (must go to phone settings) or "undetermined" (we can ask). */
export async function getNotificationPermission(): Promise<"granted" | "denied" | "undetermined"> {
  if (Platform.OS === "web") return "denied";
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status === "granted") return "granted";
  return canAskAgain ? "undetermined" : "denied";
}

export async function requestNotificationPermission(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === "granted";
}

export function setupNotificationResponseHandler(
  onNavigate: (route: string) => void,
): { remove: () => void } {
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const route = response.notification.request.content.data?.route as string | undefined;
    if (route) onNavigate(route);
  });
  return { remove: () => sub.remove() };
}

// ─── Turnover tax registration reminders (Phase 2, F2) ───────────────────────
// 14 and 3 days before the last day to send the turnover tax application,
// while it hasn't been sent. Pass null to cancel them (sent, registered, or
// no longer wanted). Never throws.
const TURNOVER_REGISTER_IDS = ["turnover-register-14", "turnover-register-3"];

export async function scheduleTurnoverRegisterReminders(due: Date | null): Promise<void> {
  try {
    await Promise.all(TURNOVER_REGISTER_IDS.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
    if (!due) return;
    const { reminderDates } = await import("@/lib/turnoverRegister");
    for (const r of reminderDates(due)) {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: {
          title: r.daysBefore === 3 ? "Turnover tax: 3 days left to register" : "Turnover tax: 2 weeks left to register",
          body: `Send your turnover tax application to SARS by ${fmtShortDate(due)}.`,
          data: { route: "/turnover-register" },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
      });
    }
  } catch (e) {
    console.warn("Turnover tax reminders not scheduled:", e);
  }
}
