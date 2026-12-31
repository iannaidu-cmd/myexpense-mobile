// ─── Guided steps for things done at SARS (Phase 2, brief phase 6) ───────────
// MyExpense can't register anyone or make arrangements with SARS. These
// guides say, in plain words, whether a step applies to the person and how
// to do it themselves. From SARS's own pages, read 31 Dec 2026:
//  - VAT: "Register for VAT" page (thresholds from 1 April 2026).
//  - Provisional tax: "Provisional Tax" page. There is no separate
//    registration any more; the person asks for an IRP6 on eFiling.
//  - Paying over time: guide GEN-DC-20-G03, "Deferral of Payment
//    Arrangements on eFiling", revision 6, effective 16 Nov 2026.
// ─────────────────────────────────────────────────────────────────────────────

import { lastBusinessDayOnOrBefore } from "@/lib/publicHolidays";
import { lastDayOfFeb } from "@/lib/sarsDates";
import { INTEREST_EXEMPTION_FROM_65, INTEREST_EXEMPTION_UNDER_65 } from "@/lib/taxRules";
import { VAT_COMPULSORY_THRESHOLD, VAT_VOLUNTARY_THRESHOLD, countsTowardVatTurnover, incomeExVat } from "@/lib/vat";

export type SarsGuideId = "vat" | "provisional" | "payment_plan";

export const SARS_GUIDES_CHECKED = "31 Dec 2026";
export const EFILING_LOGIN_URL = "https://secure.sarsefiling.co.za/app/login";
export const SARS_CONTACT_CENTRE = "0800 00 7277";
/** VAT applications must be made within this many business days of going over the limit. */
export const VAT_REGISTER_BUSINESS_DAYS = 21;
/** A person without a business, whose interest, rent and similar income is
 *  no more than this, is not a provisional taxpayer. */
export const PROVISIONAL_SMALL_OTHER_INCOME = 30_000;
/** The payment plan eFiling suggests first, in months. */
export const PAYMENT_PLAN_DEFAULT_MONTHS = 6;

const rand = (n: number) => `R${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
const millions = (n: number) => `R${n / 1_000_000} million`;

export interface SarsGuide {
  title: string;
  intro: string;
  /** Who it applies to and the rules, in plain lines. */
  rules: string[];
  steps: string[];
  /** A second way, when SARS offers one. */
  other?: string;
  /** Things that stop it, or to know before starting. */
  notes: string[];
  source: string;
  url: string;
}

export const SARS_GUIDES: Record<SarsGuideId, SarsGuide> = {
  vat: {
    title: "Register for VAT",
    intro: "VAT is charged on what a registered business sells. Once registered, you add VAT to your invoices and claim back the VAT on your business costs.",
    rules: [
      `You must register if your business income goes over ${millions(VAT_COMPULSORY_THRESHOLD)} in any 12 months in a row, or a signed contract means it will.`,
      `Apply within ${VAT_REGISTER_BUSINESS_DAYS} business days of going over.`,
      `You can choose to register once your business income is over ${rand(VAT_VOLUNTARY_THRESHOLD)} in the past 12 months.`,
      "Salary from a job doesn't count towards these amounts.",
    ],
    steps: [
      "Log in to SARS eFiling.",
      "Open SARS Registered Details and choose Maintain SARS Registered Details. Tap I Agree.",
      "Under Revenue, choose VAT under My tax products, then Add new product registration.",
      "Fill in your trading name, the date VAT starts for you, your business activity code, your sales, how you'll account for VAT and how often you'll file, your contact details, addresses and bank details.",
      "Submit it. SARS may ask you to do a face scan to confirm it's you.",
    ],
    other: "Or book a phone or video appointment on SARS eBooking, with the reason VAT registration.",
    notes: [
      "Your business activity code is in SARS's trade classification guide.",
      "SARS checks each application. Where nothing needs checking, the VAT number comes straight away.",
      "If you choose to register, VAT starts from the day you apply. It can't be backdated.",
      "Send the documents SARS asks for with the application, or it takes longer.",
    ],
    source: "SARS register for VAT page",
    url: "https://www.sars.gov.za/types-of-tax/value-added-tax/register-for-vat/",
  },
  provisional: {
    title: "Provisional tax",
    intro: "Provisional tax isn't an extra tax. It's paying your income tax in parts during the year, so you don't owe a big amount at the end.",
    rules: [
      "Anyone who earns money other than a salary, like from their own business or from rent, pays provisional tax.",
      `Interest under ${rand(INTEREST_EXEMPTION_UNDER_65)} a year (${rand(INTEREST_EXEMPTION_FROM_65)} from age 65) and tax-free savings don't count.`,
      `If you don't run a business and your interest, rent and similar income is ${rand(PROVISIONAL_SMALL_OTHER_INCOME)} or less for the year, you don't need to.`,
      "There's no separate registration. You add provisional tax on eFiling and send an IRP6 return for each payment.",
    ],
    steps: [
      "Log in to SARS eFiling.",
      "Add provisional tax to your tax products.",
      "Ask for an IRP6 return for the payment that's due.",
      "Fill in what you expect to earn for the whole tax year, then pay the amount it shows.",
    ],
    notes: [
      "The first payment is due by 31 August and the second by the end of February. A third, optional payment can be made by the end of September.",
      "If a date falls on a weekend or public holiday, pay by the business day before.",
      "Paying late, or guessing your income too low, can mean penalties and interest.",
    ],
    source: "SARS provisional tax page",
    url: "https://www.sars.gov.za/types-of-tax/provisional-tax/",
  },
  payment_plan: {
    title: "Pay SARS over time",
    intro: "If you can't pay what you owe SARS in one go, you can ask for a payment plan on eFiling.",
    rules: [
      "This works for income tax, VAT, PAYE, UIF and SDL, and for admin penalties.",
      "Each request covers one kind of tax only.",
    ],
    steps: [
      "Log in to SARS eFiling.",
      "Open your statement of account or notice of assessment where the amount owing shows.",
      "Tap Payment Arrangement and choose the kind of tax.",
      `eFiling suggests a plan over ${PAYMENT_PLAN_DEFAULT_MONTHS} months. Accept it, or propose how many months and when the first payment starts.`,
      "Confirm, and upload any documents SARS asks for.",
    ],
    notes: [
      "eFiling won't let you ask if you have returns still to send, already have a plan for that tax, or didn't keep to a plan before.",
      `In those cases, call SARS on ${SARS_CONTACT_CENTRE}.`,
      "A plan you save but don't finish is cleared at midnight.",
    ],
    source: "SARS guide to payment arrangements on eFiling (revised 16 Nov 2026)",
    url: "https://www.sars.gov.za/wp-content/uploads/Ops/Guides/GEN-DC-20-G03-Deferral-of-Payment-Arrangements-on-eFiling-External-Guide.pdf",
  },
};

export const VAT_ACTIVITY_CODES_URL =
  "https://www.sars.gov.za/wp-content/uploads/Ops/Guides/LAPD-VAT-G01-VAT-403-Vendors-and-Employers-Trade-Classification-Guide.pdf";
export const SARS_EBOOKING_TOOL_URL = "https://tools.sars.gov.za/SARSeBooking";

/** Business income without VAT in the 12 months up to `today`. Same rule as
 *  the VAT screen's tracker (app/vat-summary.tsx). */
export function trailing12VatTurnover(
  rows: { date: string; amount: number | string; vat_amount?: number | string | null; source?: string | null; category?: string | null; recoupment_vehicle_id?: string | null }[],
  today: Date = new Date(),
): number {
  const cutoff = new Date(today);
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const cutoffStr = cutoff.toISOString().split("T")[0];
  return rows.filter((e) => e.date >= cutoffStr && countsTowardVatTurnover(e)).reduce((s, e) => s + incomeExVat(e), 0);
}

export type VatPosition = "registered" | "must" | "may" | "not_yet";

export function vatPosition(registered: boolean, turnover12: number): VatPosition {
  if (registered) return "registered";
  if (turnover12 > VAT_COMPULSORY_THRESHOLD) return "must";
  if (turnover12 > VAT_VOLUNTARY_THRESHOLD) return "may";
  return "not_yet";
}

/** The next provisional tax payment on or after `today`: 31 August or the
 *  end of February, moved to the business day before when needed. */
export function nextProvisionalPayment(today: Date = new Date()): { due: Date; which: "first" | "second" } {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startYear = d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1;
  const first = lastBusinessDayOnOrBefore(new Date(startYear, 7, 31));
  const second = lastBusinessDayOnOrBefore(lastDayOfFeb(startYear + 1));
  if (d <= first) return { due: first, which: "first" };
  if (d <= second) return { due: second, which: "second" };
  return { due: lastBusinessDayOnOrBefore(new Date(startYear + 1, 7, 31)), which: "first" };
}
