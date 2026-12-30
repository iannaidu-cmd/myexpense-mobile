// ─── Phase 2 feature flags ────────────────────────────────────────────────────
// Phase 2 (employees and employers) ships in steps, each behind a flag:
//
//   phase2_roles     The three-way choice (welcome, confirm details, How you
//                    earn), tab bar and Home by role, the SARS dates list.
//   phase2_employee  Employee screens (travel check and claim, IRP5s,
//                    deductions, tax pack).
//   phase2_company   The company workspace. Also decides whether "Employer"
//                    can be picked at all, so nobody lands on a screen that
//                    isn't built yet.
//   phase2_breaks    Tax breaks for individuals (brief phase 6, F1 to F13):
//                    the regrouped Tax breaks screen and its cards, turnover
//                    tax for individuals, the new categories and the
//                    activity feed.
//
// Flags are baked in at build time from EXPO_PUBLIC_PHASE2_FLAGS, a comma
// list such as "phase2_roles,phase2_employee". The production profile in
// eas.json doesn't set it, so every flag is off and store builds behave
// exactly as they did before Phase 2. Test builds use the "phase2" profile.
// ─────────────────────────────────────────────────────────────────────────────

export type FeatureFlag = "phase2_roles" | "phase2_employee" | "phase2_company" | "phase2_breaks";

export function parseFlags(raw: string | undefined | null): Set<FeatureFlag> {
  const known: FeatureFlag[] = ["phase2_roles", "phase2_employee", "phase2_company", "phase2_breaks"];
  const out = new Set<FeatureFlag>();
  for (const part of (raw ?? "").split(",")) {
    const f = part.trim() as FeatureFlag;
    if (known.includes(f)) out.add(f);
  }
  // Employee and company screens sit on top of the role foundations.
  if (out.has("phase2_employee") || out.has("phase2_company") || out.has("phase2_breaks")) out.add("phase2_roles");
  return out;
}

const FLAGS = parseFlags(process.env.EXPO_PUBLIC_PHASE2_FLAGS);

export function isEnabled(flag: FeatureFlag): boolean {
  return FLAGS.has(flag);
}
