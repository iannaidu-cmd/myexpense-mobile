// ─── Pay details for one person in one payroll month (SARS coverage) ─────────
// An IRP5 shows more than salary. The employer reports each part of the pay
// under its own SARS source code, and what was taken off for pension, a
// retirement annuity and medical aid. This holds those details for one pay
// line, in the same order as payroll_months.pay_lines (column pay_line_parts).
//
// Gross pay (the pay line itself) is all the cash pay for the month. Bonus,
// commission, overtime and the travel allowance are parts of it. Benefits
// (company car, medical aid or pension the employer pays) are not cash and
// come on top. Source codes (SARS guide for codes applicable to employees'
// tax certificates, PAYE-AE-06-G06):
//   3601 salary (gross pay less the parts below)
//   3605 annual payment (bonus)   3606 commission   3607 overtime
//   3701 travel allowance          3802 company car benefit
//   3810 medical aid paid by the employer (with 4474)
//   3817 pension, provident or retirement annuity paid by the employer (with 4472)
//   4001 pension or provident fund contributions (employee's plus employer's)
//   4005 medical aid contributions (employee's plus employer's)
//   4006 retirement annuity contributions
// Remuneration (Fourth Schedule): gross pay, less the 20% of a travel
// allowance not taxed through payroll, plus 80% of the car benefit and the
// medical aid and pension the employer pays.
// PAYE estimate: remuneration less pension, provident and annuity
// contributions (up to the yearly cap), tax from the tables less the primary
// rebate, then less the medical aid tax credit for the people on the medical
// aid (SARS monthly credits), never below zero. The extra credit for people
// 65 or older (s6B(3)(a)(i)): a third (33.3%) of the medical aid paid above
// three times that credit. People who turn 65 (or 75) in the tax year get the
// secondary (and tertiary) rebate from 1 March of that year. Donations to
// approved (section 18A) organisations through payroll come off too, up to
// 5% of remuneration after retirement contributions, and show under 4030 at
// the full amount. SARS Guide for employers in respect of employees' tax
// (PAYE-GEN-01-G21, 2027 tax year, revision 1), 7.3.2, 7.3.3, 7.4,
// 7.5, 13.6 and 13.7; checked against it 2 Jan 2027.
// UIF: remuneration less commission (UIF Act exclusion), to the ceiling.
// SDL: remuneration less the allowed retirement contributions (employee's
// and employer's, same 27.5% and yearly cap as PAYE) and payroll donations
// (employer guide 7.5).
// ─────────────────────────────────────────────────────────────────────────────

import { raDeductionCap, taxDataForYear } from "@/lib/taxRules";

export const PAY_PARTS_CHECKED = "2 Jan 2027";
/** Share of a travel allowance or company car benefit taxed through payroll. */
export const PAYE_ALLOWANCE_SHARE = 0.8;

export interface PayLineParts {
  bonus?: number;
  commission?: number;
  overtime?: number;
  travel?: number;
  car?: number;
  employerMedical?: number;
  employerPension?: number;
  pension?: number;
  annuity?: number;
  medical?: number;
  /** People on the medical aid, the employee included (for the tax credit). */
  medicalMembers?: number;
  /** Donations to approved (section 18A) organisations taken off their pay. */
  donation?: number;
  /** 65 = turns 65 to 74 in this tax year; 75 = turns 75 or more. Absent = under 65. */
  ageGroup?: 65 | 75;
}
/** Share of medical aid above 3x the credit given back to people 65 or older (s6B). */
export const ADDITIONAL_MEDICAL_CREDIT_RATE = 0.333;
/** Most of the pay (after retirement contributions) that payroll donations may take off PAYE. */
export const PAYROLL_DONATION_SHARE = 0.05;
export const PAY_PARTS_SOURCE = "SARS Guide for employers in respect of employees' tax 2027 (PAYE-GEN-01-G21)";
export const MAX_MEDICAL_MEMBERS = 20;

export const PART_KEYS = [
  "bonus", "commission", "overtime", "travel", "car", "employerMedical", "employerPension", "pension", "annuity", "medical", "donation",
] as const;
export type PartKey = (typeof PART_KEYS)[number];

/** Parts of gross pay (cash). */
export const CASH_PART_KEYS: PartKey[] = ["bonus", "commission", "overtime", "travel"];

const round2 = (n: number) => Math.round(n * 100) / 100;
const v = (p: PayLineParts | null | undefined, k: PartKey) => {
  const n = Number(p?.[k] ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Keeps only positive amounts; null when there is nothing. */
export function cleanParts(p: unknown): PayLineParts | null {
  if (!p || typeof p !== "object") return null;
  const out: PayLineParts = {};
  for (const k of PART_KEYS) {
    const n = v(p as PayLineParts, k);
    if (n > 0) out[k] = round2(n);
  }
  const members = Math.floor(Number((p as PayLineParts).medicalMembers ?? 0));
  if (members > 0 && (out.medical || out.employerMedical)) out.medicalMembers = Math.min(members, MAX_MEDICAL_MEMBERS);
  const age = Number((p as PayLineParts).ageGroup);
  if (age === 65 || age === 75) out.ageGroup = age;
  return Object.keys(out).length ? out : null;
}

/** Bonus, commission, overtime and travel allowance together. */
export const cashParts = (p: PayLineParts | null | undefined) => round2(CASH_PART_KEYS.reduce((s, k) => s + v(p, k), 0));

/** The parts of gross pay can't add up to more than gross pay. */
export const partsFit = (gross: number, p: PayLineParts | null | undefined) => cashParts(p) <= round2(gross) + 0.001;

/** 3601: gross pay less bonus, commission, overtime and travel allowance. */
export const salaryPart = (gross: number, p: PayLineParts | null | undefined) => Math.max(0, round2(gross - cashParts(p)));

/** Benefits the employer gives on top of cash pay. */
export const benefits = (p: PayLineParts | null | undefined) => round2(v(p, "car") + v(p, "employerMedical") + v(p, "employerPension"));

/** What the employer pays in cash on top of gross pay (medical aid and pension). */
export const employerContributions = (p: PayLineParts | null | undefined) => round2(v(p, "employerMedical") + v(p, "employerPension"));

/** The month's remuneration: taxable cash pay plus taxable benefits. */
export const remuneration = (gross: number, p: PayLineParts | null | undefined) =>
  Math.max(
    0,
    round2(
      gross -
        (1 - PAYE_ALLOWANCE_SHARE) * v(p, "travel") +
        PAYE_ALLOWANCE_SHARE * v(p, "car") +
        v(p, "employerMedical") +
        v(p, "employerPension"),
    ),
  );


/** Pay UIF is worked out on (before the ceiling): remuneration less commission. */
export const uifBase = (gross: number, p: PayLineParts | null | undefined) => Math.max(0, round2(remuneration(gross, p) - v(p, "commission")));

/** The month's medical aid tax credit for the people on the medical aid. */
export function monthlyMedicalCredit(p: PayLineParts | null | undefined, payeYear: string): number {
  const n = Math.floor(Number(p?.medicalMembers ?? 0));
  if (!(n > 0) || !(v(p, "medical") + v(p, "employerMedical") > 0)) return 0;
  const c = taxDataForYear(payeYear).medicalCredit;
  return n === 1 ? c.taxpayerOrSoleDependant : c.taxpayerPlusOneDependant + (n - 2) * c.additionalDependant;
}

/** The extra monthly credit for someone 65 or older: 33.3% of the medical aid
 *  paid above three times their medical aid credit. */
export function monthlyAdditionalMedicalCredit(p: PayLineParts | null | undefined, payeYear: string): number {
  if (!p?.ageGroup) return 0;
  const over = v(p, "medical") + v(p, "employerMedical") - 3 * monthlyMedicalCredit(p, payeYear);
  return over > 0 ? round2(over * ADDITIONAL_MEDICAL_CREDIT_RATE) : 0;
}

/** Age group for a tax year from a South African ID number (YYMMDD...): the
 *  age they reach by the last day of February that ends the year. Null when
 *  the number isn't a 13-digit SA ID (a passport number, say). */
export function ageGroupFromId(idNumber: string | null | undefined, payeYear: string, today: Date = new Date()): 65 | 75 | null | undefined {
  const id = (idNumber ?? "").trim();
  if (!/^[0-9]{13}$/.test(id)) return null;
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const century = yy > today.getFullYear() % 100 ? 1900 : 2000;
  const born = century + yy;
  const endYear = Number(payeYear.slice(0, 4)) + 1;
  // Age on the last day of February endYear.
  const age = endYear - born - (mm > 2 || (mm === 2 && dd > 29) ? 1 : 0);
  return age >= 75 ? 75 : age >= 65 ? 65 : undefined;
}

/** The month's pay the PAYE estimate is worked out on. */
export function payeBase(gross: number, p: PayLineParts | null | undefined, payeYear: string): number {
  const before = remuneration(gross, p);
  const retirement = v(p, "pension") + v(p, "annuity") + v(p, "employerPension");
  const cap = raDeductionCap(Math.max(0, before) * 12, payeYear) / 12;
  const afterRetirement = Math.max(0, before - Math.min(retirement, cap));
  const donations = Math.min(v(p, "donation"), afterRetirement * PAYROLL_DONATION_SHARE);
  return Math.max(0, round2(afterRetirement - donations));
}

/** Pay the SDL is worked out on (and the R500 000 test): remuneration less
 *  the allowed retirement contributions and payroll donations, the same
 *  amount PAYE starts from.
 *  The cap doesn't depend on the year's tables beyond the Rand limit. */
export const sdlBase = (gross: number, p: PayLineParts | null | undefined, payeYear: string) => payeBase(gross, p, payeYear);

/** The IRP5 amounts one pay line adds, by code. */
export function partCodes(gross: number, p: PayLineParts | null | undefined) {
  return {
    "3601": salaryPart(gross, p),
    "3605": v(p, "bonus"),
    "3606": v(p, "commission"),
    "3607": v(p, "overtime"),
    "3701": v(p, "travel"),
    "3802": v(p, "car"),
    "3810": v(p, "employerMedical"),
    "3817": v(p, "employerPension"),
    "4001": round2(v(p, "pension") + v(p, "employerPension")),
    "4005": round2(v(p, "medical") + v(p, "employerMedical")),
    "4006": v(p, "annuity"),
    "4472": v(p, "employerPension"),
    "4474": v(p, "employerMedical"),
    "4030": v(p, "donation"),
  };
}
export type PartCode = keyof ReturnType<typeof partCodes>;
export const PART_CODES: PartCode[] = ["3601", "3605", "3606", "3607", "3701", "3802", "3810", "3817", "4001", "4005", "4006", "4030", "4472", "4474"];

export const CODE_LABEL: Record<PartCode, string> = {
  "3601": "Salary",
  "3605": "Bonus",
  "3606": "Commission",
  "3607": "Overtime",
  "3701": "Travel allowance",
  "3802": "Company car benefit",
  "3810": "Medical aid paid by the employer",
  "3817": "Pension or annuity paid by the employer",
  "4001": "Pension or provident fund",
  "4005": "Medical aid",
  "4006": "Retirement annuity",
  "4472": "Employer's pension or annuity payments",
  "4474": "Employer's medical aid payments",
  "4030": "Donations to approved organisations",
};
/** Income codes; the rest are deductions and contributions. */
export const INCOME_CODES: PartCode[] = ["3601", "3605", "3606", "3607", "3701", "3802", "3810", "3817"];

/** Labels for the payroll screen, plain language. */
export const PART_FIELDS: { key: PartKey; label: string; group: "cash" | "benefit" | "deduction" }[] = [
  { key: "bonus", label: "Bonus", group: "cash" },
  { key: "commission", label: "Commission", group: "cash" },
  { key: "overtime", label: "Overtime", group: "cash" },
  { key: "travel", label: "Travel allowance", group: "cash" },
  { key: "car", label: "Company car benefit", group: "benefit" },
  { key: "employerMedical", label: "Medical aid the business pays for them", group: "benefit" },
  { key: "employerPension", label: "Pension or annuity the business pays for them", group: "benefit" },
  { key: "pension", label: "Their pension or provident fund", group: "deduction" },
  { key: "annuity", label: "Their retirement annuity", group: "deduction" },
  { key: "medical", label: "Their medical aid", group: "deduction" },
  { key: "donation", label: "Their donations to approved charities (section 18A)", group: "deduction" },
];
