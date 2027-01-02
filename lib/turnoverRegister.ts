// ─── Registering for turnover tax (Phase 2, F2 registration helper) ──────────
// SARS has no way for an app to register someone, so MyExpense gets the
// person ready and they send it themselves. From SARS's "How to register"
// page and the turnover tax guide and FAQ (checked 31 Dec 2026):
//  - register online on the SARS Online Query System (SOQS), or fill in a
//    TT01 form and email it to SARS or take it to an eBooking appointment;
//  - an existing business registers before the year of assessment starts
//    (before 1 March); once the 2026 Taxation Laws Amendment Bill is law
//    (TAXATION_LAWS_2026_IN_FORCE), any time before that year ends;
//  - a new business has two months from the day it started trading;
//  - a last day on a weekend or public holiday moves to the last business
//    day before it;
//  - an incomplete application counts as not sent until it is complete.
// ─────────────────────────────────────────────────────────────────────────────

import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";
import { lastDayOfFeb } from "@/lib/sarsDates";
import { TAXATION_LAWS_2026_IN_FORCE, taxYearForDate } from "@/lib/taxRules";

export const TURNOVER_REGISTER_CHECKED = "31 Dec 2026";
export const TURNOVER_HOW_TO_REGISTER_SOURCE = "SARS turnover tax: how to register";
export const SOQS_TURNOVER_URL = "https://tools.sars.gov.za/sarsonlinequery/turnovertax";
export const TT01_FORM_URL = "https://www.sars.gov.za/tt01a-application-for-turnover-tax-manual-completion-external-form/";
export const SARS_EBOOKING_URL = "https://www.sars.gov.za/contact-us/make-an-appointment/";
/** SARS's email address for taxpayers (contact page, checked 31 Dec 2026). */
export const SARS_TAXPAYER_EMAIL = "contactus@sars.gov.za";
/** SARS rejects emails larger than this. */
export const SARS_EMAIL_LIMIT_MB = 10;

export type RegisterStatus = "not_sent" | "sent" | "registered";

export function registerStatus(appliedOn: string | null | undefined, registeredOn: string | null | undefined): RegisterStatus {
  if (registeredOn) return "registered";
  if (appliedOn) return "sent";
  return "not_sent";
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** 1 March that starts the year of assessment `d` falls in. */
export function yearStartFor(d: Date): Date {
  return new Date(d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1, 2, 1);
}

/** The same day two months later, or the month's last day if it has no such day. */
export function twoMonthsAfter(d: Date): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + 2, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}

export interface RegisterDeadline {
  /** Last day to send the application. */
  due: Date;
  /** "new" = started trading this year and still inside two months. */
  kind: "new" | "existing";
  /** The tax year turnover tax would start from, e.g. "2027/28". */
  fromTaxYear: string;
  /** Started this year, but the two months have passed. */
  missedNewBusinessWindow: boolean;
}

export function registrationDeadline(
  startedOn: string | null | undefined,
  today: Date = new Date(),
  chooseDuringYear: boolean = TAXATION_LAWS_2026_IN_FORCE,
): RegisterDeadline {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const thisYear = yearStartFor(day);
  let missed = false;
  if (startedOn) {
    const start = parse(startedOn);
    if (start >= thisYear) {
      const due = lastBusinessDayOnOrBefore(twoMonthsAfter(start));
      if (day <= due) return { due, kind: "new", fromTaxYear: taxYearForDate(iso(start)), missedNewBusinessWindow: false };
      missed = true;
    }
  }
  const nextYearStart = new Date(thisYear.getFullYear() + 1, 2, 1);
  // New rule: choose turnover tax for the year running now, before it ends.
  if (chooseDuringYear)
    return {
      due: lastBusinessDayOnOrBefore(lastDayOfFeb(nextYearStart.getFullYear())),
      kind: "existing",
      fromTaxYear: taxYearForDate(iso(thisYear)),
      missedNewBusinessWindow: missed,
    };
  return {
    due: lastBusinessDayOnOrBefore(lastDayOfFeb(nextYearStart.getFullYear())),
    kind: "existing",
    fromTaxYear: taxYearForDate(iso(nextYearStart)),
    missedNewBusinessWindow: missed,
  };
}

/** SARS asks for dates as CCYYMMDD, e.g. 20260601. */
export function sarsDate(isoDate: string | null | undefined): string | null {
  return isoDate ? isoDate.slice(0, 10).replace(/-/g, "") : null;
}

export interface Tt01Line {
  label: string;
  /** Null = MyExpense doesn't have it yet. */
  value: string | null;
  /** Where to add it, when it is missing. */
  fix?: "profile" | "start_date";
}

export interface Tt01Input {
  fullName: string | null;
  businessName: string | null;
  taxNumber: string | null;
  vatRegistered: boolean;
  vatNumber: string | null;
  email: string | null;
  phone: string | null;
  startedOn: string | null;
  inPartnership: boolean | null;
}

/** The TT01 details MyExpense holds, in the order the form asks for them. */
export function tt01Lines(p: Tt01Input): Tt01Line[] {
  const t = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  return [
    { label: "Applicant", value: p.inPartnership ? "Partnership" : "Sole proprietor" },
    { label: "Trading or other name", value: t(p.businessName) ?? t(p.fullName), fix: "profile" },
    { label: "Date the business started (CCYYMMDD)", value: sarsDate(p.startedOn), fix: "start_date" },
    { label: "Income tax reference number", value: t(p.taxNumber), fix: "profile" },
    { label: "VAT reference number", value: p.vatRegistered ? t(p.vatNumber) : "Not registered for VAT, leave blank", fix: "profile" },
    { label: "Your name and surname", value: t(p.fullName), fix: "profile" },
    { label: "Email address", value: t(p.email) },
    { label: "Cell number", value: t(p.phone), fix: "profile" },
  ];
}

/** Things the form also asks for that MyExpense does not keep. */
export const TT01_HAVE_READY = [
  "Your ID number",
  "Your business address and postal address",
  "The bank account for the business: account holder, bank, branch, branch code, account number and type",
  "The main income source code for your kind of business",
];

export function tt01EmailLink(p: { fullName: string | null; taxNumber: string | null }): string {
  const who = [p.fullName?.trim(), p.taxNumber?.trim() ? `tax number ${p.taxNumber.trim()}` : null].filter(Boolean).join(", ");
  const subject = `Turnover tax registration (TT01)${who ? `: ${who}` : ""}`;
  const body =
    "Good day\n\nPlease find my completed and signed turnover tax application form (TT01) attached.\n\nKind regards\n" +
    (p.fullName?.trim() ?? "");
  return `mailto:${SARS_TAXPAYER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Reminder dates before the deadline, at 08:00, that are still ahead. */
export function reminderDates(due: Date, now: Date = new Date()): { id: string; at: Date; daysBefore: number }[] {
  return [14, 3]
    .map((n) => ({ id: `turnover-register-${n}`, at: new Date(due.getFullYear(), due.getMonth(), due.getDate() - n, 8, 0, 0), daysBefore: n }))
    .filter((r) => r.at.getTime() > now.getTime());
}
