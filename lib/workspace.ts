// ─── Workspace (Phase 2, part 3) ──────────────────────────────────────────────
// Company records live in the same expenses and income tables as personal
// ones, told apart by company_id (NULL = personal). Which set the app shows
// is the "workspace": the owner's personal profile, or one of their
// companies (C2 switcher).
//
// Only the expense and income services read it. Personal-only features
// (home office, vehicles, free uses) always read company_id IS NULL.
//
// Without the phase2_company flag the workspace can never be a company, so
// store builds keep reading exactly the personal rows they always did.
// ─────────────────────────────────────────────────────────────────────────────

import { isEnabled } from "@/lib/featureFlags";
import { invalidatePrefix } from "@/lib/queryCache";

let activeCompanyId: string | null = null;

export function getActiveCompanyId(): string | null {
  return isEnabled("phase2_company") ? activeCompanyId : null;
}

/** Switch workspace. Clears cached queries so nothing from the other
 *  workspace is shown. */
export function setActiveCompanyId(id: string | null): void {
  const next = isEnabled("phase2_company") ? id : null;
  if (next === activeCompanyId) return;
  activeCompanyId = next;
  invalidatePrefix("");
}

/** PostgREST filter operator for company_id in the current workspace. */
export function workspaceOp(): "is" | "eq" {
  return getActiveCompanyId() ? "eq" : "is";
}

/** Value to go with workspaceOp(). */
export function workspaceValue(): string | null {
  return getActiveCompanyId();
}

/** Tag for cache keys of records read through the workspace, so a figure
 *  saved for the personal profile is never read back for a company, or the
 *  other way round (a load still running at a switch saves under its own). */
export function workspaceCacheTag(): string {
  return `ws=${getActiveCompanyId() ?? "personal"}`;
}

/** company_id to write on a new record. */
export function workspaceCompanyId(): string | null {
  return getActiveCompanyId();
}
