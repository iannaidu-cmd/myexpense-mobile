// ─── Working abroad (Phase 2, B7b) ────────────────────────────────────────────
// The foreign employment income exemption, s10(1)(o)(ii): employment income
// earned for days outside South Africa is tax-free, up to
// FOREIGN_EMPLOYMENT_EXEMPTION_CAP, when, in any 12-month period, the
// employee was outside SA for more than 183 full days in total and more than
// 60 full days in a row. Constants and sources: lib/taxRules.ts.
// Only a salary from a job counts; income from a business abroad does not.
// ─────────────────────────────────────────────────────────────────────────────

import {
  FOREIGN_EMPLOYMENT_EXEMPTION_CAP,
  FOREIGN_EMPLOYMENT_MIN_DAYS,
  FOREIGN_EMPLOYMENT_MIN_STRETCH,
} from "@/lib/taxRules";

export interface AbroadInputs {
  daysAbroad: number | null;
  longestStretch: number | null;
  foreignIncome: number | null;
}

export interface AbroadResult {
  daysOk: boolean;
  stretchOk: boolean;
  qualifies: boolean;
  /** The part of the income that may be tax-free (0 unless both tests pass). */
  exempt: number;
  /** Income above the cap, still taxed. */
  overCap: number;
}

export function foreignEmploymentExemption(a: AbroadInputs): AbroadResult {
  const days = Math.max(0, a.daysAbroad ?? 0);
  const stretch = Math.max(0, a.longestStretch ?? 0);
  const income = Math.max(0, a.foreignIncome ?? 0);
  const daysOk = days > FOREIGN_EMPLOYMENT_MIN_DAYS;
  const stretchOk = stretch > FOREIGN_EMPLOYMENT_MIN_STRETCH;
  const qualifies = daysOk && stretchOk;
  const exempt = qualifies ? Math.min(income, FOREIGN_EMPLOYMENT_EXEMPTION_CAP) : 0;
  return { daysOk, stretchOk, qualifies, exempt, overCap: qualifies ? Math.max(0, income - exempt) : 0 };
}
