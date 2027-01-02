import {
  FULLY_DELETED_TABLES,
  PAGE_SIZE,
  PROFILE_SCRUB,
  listAllFiles,
  purgeUserData,
  type PurgeClient,
} from "../../supabase/functions/_shared/purgeAccount";

// Decision 4 (30 Dec 2026): account deletion clears every personal profile
// field, deletes tax_liability_estimates, pages through all receipt files
// and fails on any error.

type Call = { table: string; op: string; values?: unknown; filters: [string, string, unknown][] };

/** A stand-in Supabase client that records each call. */
function fakeClient(opts: {
  files: Record<string, { name: string; id: string | null }[]>;
  keptSlips?: string[];
  failTable?: string;
  failList?: boolean;
  failRemove?: boolean;
}) {
  const calls: Call[] = [];
  const removed: string[] = [];
  const listCalls: { prefix: string; offset: number }[] = [];
  const client: PurgeClient = {
    from(table: string) {
      const call: Call = { table, op: "", filters: [] };
      calls.push(call);
      const q: any = {
        select: () => ((call.op = "select"), q),
        delete: () => ((call.op = "delete"), q),
        update: (v: unknown) => ((call.op = "update"), (call.values = v), q),
        eq: (c: string, v: unknown) => (call.filters.push(["eq", c, v]), q),
        in: (c: string, v: unknown) => (call.filters.push(["in", c, v]), q),
        then: (resolve: (r: any) => void) =>
          resolve(
            table === opts.failTable
              ? { data: null, error: { message: "boom" } }
              : { data: call.op === "select" ? (opts.keptSlips ?? []).map((p) => ({ storage_path: p })) : null, error: null },
          ),
      };
      return q;
    },
    storage: {
      from: () => ({
        list: async (prefix: string, { limit, offset }: { limit: number; offset: number }) => {
          listCalls.push({ prefix, offset });
          if (opts.failList) return { data: null, error: { message: "list failed" } };
          return { data: (opts.files[prefix] ?? []).slice(offset, offset + limit), error: null };
        },
        remove: async (paths: string[]) => {
          if (opts.failRemove) return { data: null, error: { message: "remove failed" } };
          removed.push(...paths);
          return { data: [], error: null };
        },
      }),
    },
  };
  return { client, calls, removed, listCalls };
}

const U = "user-1";
const file = (name: string) => ({ name, id: `id-${name}` });
const folder = (name: string) => ({ name, id: null });

describe("listAllFiles", () => {
  it("goes into every expense folder and pages past 1000 files", async () => {
    const many = Array.from({ length: 1234 }, (_, i) => file(`r${i}.jpg`));
    const { client, listCalls } = fakeClient({
      files: { [U]: [folder("exp-a"), folder("exp-b")], [`${U}/exp-a`]: many, [`${U}/exp-b`]: [file("b.jpg")] },
    });
    const all = await listAllFiles(client, U);
    expect(all).toHaveLength(1235);
    expect(all).toContain(`${U}/exp-a/r1233.jpg`);
    expect(all).toContain(`${U}/exp-b/b.jpg`);
    expect(listCalls.filter((c) => c.prefix === `${U}/exp-a`).length).toBe(13); // 1234 files, 100 a page
  });

  it("throws when storage can't list", async () => {
    const { client } = fakeClient({ files: {}, failList: true });
    await expect(listAllFiles(client, U)).rejects.toThrow("list failed");
  });
});

describe("purgeUserData", () => {
  const files = {
    [U]: [folder("exp-a"), folder("exp-b")],
    [`${U}/exp-a`]: [file("a.jpg")],
    [`${U}/exp-b`]: [file("slip.jpg")],
  };

  it("removes every file except slips on approved or paid claims", async () => {
    const { client, removed } = fakeClient({ files, keptSlips: [`${U}/exp-b/slip.jpg`] });
    const s = await purgeUserData(client, U, "2027-02-01T00:00:00Z");
    expect(removed).toEqual([`${U}/exp-a/a.jpg`]);
    expect(s).toEqual({ filesRemoved: 1, slipsKept: 1 });
  });

  it("deletes tax_liability_estimates and the other personal tables", async () => {
    const { client, calls } = fakeClient({ files });
    await purgeUserData(client, U, "2027-02-01T00:00:00Z");
    const deleted = calls.filter((c) => c.op === "delete").map((c) => c.table);
    expect(FULLY_DELETED_TABLES).toContain("tax_liability_estimates");
    for (const t of [...FULLY_DELETED_TABLES, "receipts"]) expect(deleted).toContain(t);
    expect(deleted.indexOf("mileage_trips")).toBeLessThan(deleted.indexOf("vehicles"));
    const claimDelete = calls.find((c) => c.table === "claims" && c.op === "delete")!;
    expect(claimDelete.filters).toContainEqual(["in", "status", ["waiting", "rejected"]]);
  });

  it("clears every personal profile field and keeps the given purge date", async () => {
    const { client, calls } = fakeClient({ files });
    await purgeUserData(client, U, "2027-02-01T00:00:00Z");
    const profile = calls.find((c) => c.table === "profiles")!;
    expect(profile.filters).toEqual([["eq", "id", U]]);
    expect(profile.values).toMatchObject({
      date_of_birth: null,
      vat_number: null,
      vat_category: null,
      medical_aid_monthly: null,
      medical_aid_dependants: 0,
      has_disability: false,
      vat_registered: false,
      full_name: null,
      tax_number: null,
      earning_type: null,
      purged_at: "2027-02-01T00:00:00Z",
    });
    expect(Object.keys(PROFILE_SCRUB)).toEqual(expect.arrayContaining(["date_of_birth", "vat_number", "medical_aid_monthly"]));
  });

  it("keeps expenses but strips their slip references, and clears the user's company memberships", async () => {
    const { client, calls } = fakeClient({ files });
    await purgeUserData(client, U, "2027-02-01T00:00:00Z");
    expect(calls.find((c) => c.table === "expenses")).toMatchObject({ op: "update", values: { receipt_url: null, storage_path: null, ocr_raw: null } });
    expect(calls.find((c) => c.table === "company_members")).toMatchObject({ op: "update", values: { invited_email: null, status: "left" } });
    expect(calls.some((c) => c.table === "expenses" && c.op === "delete")).toBe(false);
    expect(calls.some((c) => c.table === "income")).toBe(false);
  });

  it("keeps renewal notices and usage events but clears the email and user id", async () => {
    const { client, calls } = fakeClient({ files });
    await purgeUserData(client, U, "2027-02-01T00:00:00Z");
    expect(calls.find((c) => c.table === "annual_renewal_notices")).toMatchObject({
      op: "update",
      values: { sent_to: null },
      filters: [["eq", "user_id", U]],
    });
    expect(calls.find((c) => c.table === "funnel_events")).toMatchObject({
      op: "update",
      values: { user_id: null },
      filters: [["eq", "user_id", U]],
    });
    expect(calls.some((c) => (c.table === "annual_renewal_notices" || c.table === "funnel_events") && c.op === "delete")).toBe(false);
  });

  it("fails, and leaves the profile alone, when a file can't be removed", async () => {
    const { client, calls } = fakeClient({ files, failRemove: true });
    await expect(purgeUserData(client, U, "2027-02-01T00:00:00Z")).rejects.toThrow("remove failed");
    expect(calls.some((c) => c.table === "profiles")).toBe(false);
  });

  it("fails when a table can't be cleared", async () => {
    const { client, calls } = fakeClient({ files, failTable: "tax_liability_estimates" });
    await expect(purgeUserData(client, U, "2027-02-01T00:00:00Z")).rejects.toThrow("tax_liability_estimates: boom");
    expect(calls.some((c) => c.table === "profiles")).toBe(false);
  });
});
