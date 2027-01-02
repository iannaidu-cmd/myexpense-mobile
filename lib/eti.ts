// ─── Young staff incentive (Phase 2, D7 and L6) ───────────────────────────────
// The employment tax incentive (ETI): an employer may pay less PAYE for each
// qualifying employee aged 18 to 29, for the first 24 months they work there.
// The owner claims it on the EMP201, the monthly payroll form.
//
// SARS table from 1 April 2025 (SARS ETI guide, PAYE-GEN-01-G05, and "ETI
// changes with effect from 1 April 2025"), for a month of 160 hours or more:
//
//   Monthly pay              First 12 months             Next 12 months
//   Below R2,500             60% of pay                  30% of pay
//   R2,500 to R5,499.99      R1,500                      R750
//   R5,500 to R7,499.99      R1,500 - 0.75 x (pay -      R750 - 0.375 x (pay -
//                            R5,500)                     R5,500)
//   R7,500 or more           nothing                     nothing
//
// Under 160 hours in the month, the pay is grossed up to 160 hours, the table
// is applied, and the answer is scaled back by hours / 160.
//
// We only estimate and explain. We never suggest changes to pay or hiring.
// ─────────────────────────────────────────────────────────────────────────────

export const ETI_SOURCE = "SARS employment tax incentive guide";
export const ETI_CHECKED = "27 Dec 2026";

export const ETI_FULL_MONTH_HOURS = 160;
export const ETI_MIN_AGE = 18;
export const ETI_MAX_AGE = 29;
export const ETI_MAX_MONTHS = 24;
export const ETI_FIRST_PERIOD_MONTHS = 12;
/** Employment that started before this date never qualifies. */
export const ETI_EARLIEST_START = "2013-10-01";

export const ETI_FLAT_FROM = 2500;
export const ETI_TAPER_FROM = 5500;
/** Pay at or above this earns no incentive. */
export const ETI_PAY_LIMIT = 7500;

export const ETI_FIRST = { rate: 0.6, max: 1500, taper: 0.75 };
export const ETI_SECOND = { rate: 0.3, max: 750, taper: 0.375 };

export interface EtiEmployee {
  full_name: string;
  /** YYYY-MM-DD */
  date_of_birth: string;
  /** YYYY-MM-DD */
  start_date: string;
  end_date: string | null;
  monthly_pay: number;
  hours_a_month: number;
  has_valid_id: boolean;
  is_connected_person: boolean;
  paid_minimum_wage: boolean;
  works_in_sez: boolean;
}

export type EtiCheckId = "age" | "id" | "pay" | "connected" | "minimum_wage" | "months" | "started" | "employed";

export interface EtiCheck {
  id: EtiCheckId;
  label: string;
  ok: boolean;
}

export interface EtiResult {
  qualifies: boolean;
  /** The incentive for the month, rounded to cents. 0 when it doesn't qualify. */
  amount: number;
  /** 1-based month of employment for the month asked about; 0 before they start. */
  monthsEmployed: number;
  period: "first" | "second" | null;
  ageAtMonthEnd: number;
  checks: EtiCheck[];
  /** Plain reason for the first failed check, for the list row. */
  reason: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function parts(d: string) {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return { y: y!, m: m!, d: day! };
}

/** Last day of the month, as YYYY-MM-DD. month is 1 to 12. */
export function monthEnd(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

/** Whole years between a birth date and a day. */
export function ageOn(dateOfBirth: string, on: string): number {
  const b = parts(dateOfBirth);
  const o = parts(on);
  let age = o.y - b.y;
  if (o.m < b.m || (o.m === b.m && o.d < b.d)) age -= 1;
  return age;
}

/** Month of employment (1 = the month they started) for a calendar month. */
export function monthsEmployedIn(startDate: string, year: number, month: number): number {
  const s = parts(startDate);
  const n = (year - s.y) * 12 + (month - s.m) + 1;
  return n < 0 ? 0 : n;
}

/** The table above for a full month's pay. */
export function etiForFullMonthPay(pay: number, period: "first" | "second"): number {
  const t = period === "first" ? ETI_FIRST : ETI_SECOND;
  if (pay <= 0 || pay >= ETI_PAY_LIMIT) return 0;
  if (pay < ETI_FLAT_FROM) return round2(pay * t.rate);
  if (pay < ETI_TAPER_FROM) return t.max;
  return round2(Math.max(t.max - t.taper * (pay - ETI_TAPER_FROM), 0));
}

/** Pay grossed up to a 160-hour month, as SARS does for shorter months. */
export function fullMonthPay(pay: number, hours: number): number {
  if (hours >= ETI_FULL_MONTH_HOURS || hours <= 0) return pay;
  return (pay * ETI_FULL_MONTH_HOURS) / hours;
}

/** The incentive for one employee in one calendar month (month is 1 to 12). */
export function etiForMonth(e: EtiEmployee, year: number, month: number): EtiResult {
  const end = monthEnd(year, month);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const age = ageOn(e.date_of_birth, end);
  const months = monthsEmployedIn(e.start_date, year, month);
  const grossed = fullMonthPay(e.monthly_pay, e.hours_a_month);
  const employed = e.start_date.slice(0, 10) <= end && (!e.end_date || e.end_date.slice(0, 10) >= first);

  const checks: EtiCheck[] = [
    { id: "employed", label: "Works for the company this month", ok: employed },
    {
      id: "age",
      label: `Aged ${ETI_MIN_AGE} to ${ETI_MAX_AGE}`,
      ok: e.works_in_sez ? age >= ETI_MIN_AGE : age >= ETI_MIN_AGE && age <= ETI_MAX_AGE,
    },
    { id: "id", label: "Has a valid ID or asylum permit", ok: e.has_valid_id },
    { id: "pay", label: "Earns R7,500 a month or less", ok: grossed < ETI_PAY_LIMIT && grossed > 0 },
    { id: "minimum_wage", label: "Paid at least the minimum wage", ok: e.paid_minimum_wage },
    { id: "connected", label: "Not an owner or an owner’s family member", ok: !e.is_connected_person },
    { id: "started", label: "Started on or after 1 October 2013", ok: e.start_date.slice(0, 10) >= ETI_EARLIEST_START },
    { id: "months", label: "In their first 24 months", ok: months >= 1 && months <= ETI_MAX_MONTHS },
  ];

  const failed = checks.find((c) => !c.ok);
  const period = months >= 1 && months <= ETI_MAX_MONTHS
    ? (months <= ETI_FIRST_PERIOD_MONTHS ? "first" : "second")
    : null;
  let amount = 0;
  if (!failed && period) {
    amount = etiForFullMonthPay(grossed, period);
    if (e.hours_a_month < ETI_FULL_MONTH_HOURS) amount = round2((amount * e.hours_a_month) / ETI_FULL_MONTH_HOURS);
  }

  return {
    qualifies: !failed && amount > 0,
    amount,
    monthsEmployed: months,
    period,
    ageAtMonthEnd: age,
    checks,
    reason: failed ? REASONS[failed.id](age) : amount > 0 ? null : "No incentive at this pay",
  };
}

const REASONS: Record<EtiCheckId, (age: number) => string> = {
  employed: () => "Not working for the company this month",
  age: (age) => (age > ETI_MAX_AGE ? `Older than ${ETI_MAX_AGE}` : `Younger than ${ETI_MIN_AGE}`),
  id: () => "No valid ID or asylum permit",
  pay: () => "Earns more than R7,500 a month",
  minimum_wage: () => "Paid less than the minimum wage",
  connected: () => "An owner or an owner’s family member",
  started: () => "Started before October 2013",
  months: () => "Past the first 24 months",
};

/** Sum for a month across employees, with each person's result. */
export function etiTotal(list: EtiEmployee[], year: number, month: number): { total: number; qualifying: number } {
  let total = 0;
  let qualifying = 0;
  for (const e of list) {
    const r = etiForMonth(e, year, month);
    if (r.qualifies) {
      total += r.amount;
      qualifying += 1;
    }
  }
  return { total: round2(total), qualifying };
}
