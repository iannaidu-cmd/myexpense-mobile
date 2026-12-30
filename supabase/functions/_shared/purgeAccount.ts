// ─── Account purge steps (purge-deleted-accounts) ─────────────────────────────
// What happens to one user's data once their 30-day deletion grace period
// has passed. Kept free of Deno and npm imports so Jest can test it
// (__tests__/supabase/purgeAccount.test.ts); the edge function passes in its
// service-role Supabase client.
//
// Retained for 5 years (Tax Administration Act record keeping), stripped of
// anything that isn't the record itself:
// - expenses, income, irp5_certificates: the user's own tax records.
// - Company records (companies, assets, dividends, eti_employees,
//   payroll_months, payroll_reconciliations, provisional_payments, and the
//   company's expenses and income): the company's tax records. A company
//   outlives its owner's MyExpense account, so these are kept whole. That
//   includes eti_employees.full_name and date_of_birth: the employer has to
//   keep its young staff incentive records.
// - claims the company approved or paid: the company's expense record. The
//   slip photo they point to is kept for the same reason, even though it
//   sits in the staff member's receipt folder.
// - terms_acceptances: proof of what the person agreed to. No personal data
//   beyond the user id.
// - annual_renewal_notices: proof the yearly renewal notice was sent, and
//   when. Kept, with the email it went to cleared.
// - funnel_events: app usage counts. Kept, with the user id cleared, so the
//   numbers stay the same but no longer point to the person.
//
// Removed or cleared:
// - Receipt and slip photos in storage (every folder, paged), except slips
//   for approved or paid claims.
// - receipts, mileage_trips, vehicles (odometer readings go with them),
//   bank_accounts, home_office_settings, tax_summary, tax_liability_estimates.
// - Claims still waiting or rejected: never part of a company's records.
// - company_members rows for the user: email cleared, status "left".
// - The profile's personal fields (PROFILE_SCRUB). The row stays: retained
//   records cascade from it.
// ─────────────────────────────────────────────────────────────────────────────

export const RECEIPTS_BUCKET = "receipts";

/** Order matters: mileage_trips before vehicles (foreign key). */
export const FULLY_DELETED_TABLES = [
  "mileage_trips",
  "vehicles",
  "bank_accounts",
  "home_office_settings",
  "tax_summary",
  "tax_liability_estimates",
] as const;

/** Claims in these states are the company's records and are kept. */
export const KEPT_CLAIM_STATUSES = ["approved", "paid"] as const;
export const REMOVED_CLAIM_STATUSES = ["waiting", "rejected"] as const;

/** Every personal field on the profile, cleared. purged_at is set separately. */
export const PROFILE_SCRUB = {
  full_name: null,
  business_name: null,
  phone: null,
  tax_number: null,
  work_type: null,
  // The trigger that keeps earning_type in step with work_type leaves it
  // alone when work_type is cleared.
  earning_type: null,
  push_token: null,
  date_of_birth: null,
  vat_number: null,
  vat_category: null,
  vat_registered: false,
  medical_aid_monthly: null,
  medical_aid_dependants: 0,
  has_disability: false,
  // Phase 2 answers about the person's own tax situation.
  travel_allowance_type: null,
  commission_over_half: null,
  has_company_car: null,
  has_side_income: null,
  travel_check_tax_year: null,
} as const;

/** Storage page size. Supabase lists at most 1000 per call; smaller pages
 *  keep each call quick. */
export const PAGE_SIZE = 100;

type Result<T> = { data: T | null; error: { message: string } | null };
type Entry = { name: string; id: string | null };

/** The part of the Supabase client the purge uses. */
export interface PurgeClient {
  from(table: string): any;
  storage: {
    from(bucket: string): {
      list(prefix: string, opts: { limit: number; offset: number }): Promise<Result<Entry[]>>;
      remove(paths: string[]): Promise<Result<unknown>>;
    };
  };
}

/** Every file path under `prefix`, through every folder and page. A folder
 *  comes back with a null id. Throws on any storage error. */
export async function listAllFiles(client: PurgeClient, prefix: string): Promise<string[]> {
  const bucket = client.storage.from(RECEIPTS_BUCKET);
  const files: string[] = [];
  const folders = [prefix];
  while (folders.length > 0) {
    const folder = folders.shift()!;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await bucket.list(folder, { limit: PAGE_SIZE, offset });
      if (error) throw new Error(`storage list ${folder}: ${error.message}`);
      const page = data ?? [];
      for (const e of page) {
        const path = `${folder}/${e.name}`;
        if (e.id == null) folders.push(path);
        else files.push(path);
      }
      if (page.length < PAGE_SIZE) break;
    }
  }
  return files;
}

/** Removes files in batches. Throws on any storage error. */
export async function removeFiles(client: PurgeClient, paths: string[]): Promise<void> {
  const bucket = client.storage.from(RECEIPTS_BUCKET);
  for (let i = 0; i < paths.length; i += PAGE_SIZE) {
    const { error } = await bucket.remove(paths.slice(i, i + PAGE_SIZE));
    if (error) throw new Error(`storage remove: ${error.message}`);
  }
}

const check = (label: string, r: { error: { message: string } | null }) => {
  if (r.error) throw new Error(`${label}: ${r.error.message}`);
};

export interface PurgeSummary {
  filesRemoved: number;
  slipsKept: number;
}

/** Removes or clears one user's data as described above. Safe to run again
 *  on an account that was already purged (the clean-up for older purges).
 *  Throws on the first error so the account is reported as failed. */
export async function purgeUserData(client: PurgeClient, userId: string, purgedAt: string): Promise<PurgeSummary> {
  // Slips the company keeps.
  const keptClaims: Result<{ storage_path: string | null }[]> = await client
    .from("claims")
    .select("storage_path")
    .eq("user_id", userId)
    .in("status", [...KEPT_CLAIM_STATUSES]);
  check("claims (kept slips)", keptClaims);
  const keep = new Set((keptClaims.data ?? []).map((c) => c.storage_path).filter((p): p is string => !!p));

  const all = await listAllFiles(client, userId);
  const toRemove = all.filter((p) => !keep.has(p));
  await removeFiles(client, toRemove);

  check("receipts", await client.from("receipts").delete().eq("user_id", userId));
  for (const table of FULLY_DELETED_TABLES) {
    check(table, await client.from(table).delete().eq("user_id", userId));
  }
  check(
    "claims (waiting, rejected)",
    await client.from("claims").delete().eq("user_id", userId).in("status", [...REMOVED_CLAIM_STATUSES]),
  );
  check(
    "company_members",
    await client.from("company_members").update({ invited_email: null, status: "left" }).eq("user_id", userId),
  );
  // Expenses are kept; their receipt and scan references point at files
  // removed above.
  check(
    "expenses",
    await client.from("expenses").update({ receipt_url: null, storage_path: null, ocr_raw: null }).eq("user_id", userId),
  );
  // Kept as records, without anything that points to the person.
  check("annual_renewal_notices", await client.from("annual_renewal_notices").update({ sent_to: null }).eq("user_id", userId));
  check("funnel_events", await client.from("funnel_events").update({ user_id: null }).eq("user_id", userId));
  check("profiles", await client.from("profiles").update({ ...PROFILE_SCRUB, purged_at: purgedAt }).eq("id", userId));

  return { filesRemoved: toRemove.length, slipsKept: all.length - toRemove.length };
}
