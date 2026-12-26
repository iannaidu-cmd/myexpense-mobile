import { parseFlags } from "@/lib/featureFlags";
import { earningTypeOf, workTypeForEarningType } from "@/lib/roles";

describe("earningTypeOf", () => {
  it("uses the saved earning type", () => {
    expect(earningTypeOf({ earning_type: "employer", work_type: "employed" })).toBe("employer");
  });

  it("derives it from work_type for accounts from before Phase 2", () => {
    expect(earningTypeOf({ earning_type: null, work_type: "employed" })).toBe("employee");
    for (const w of ["sole", "freelancer", "contractor", "other", null]) {
      expect(earningTypeOf({ earning_type: null, work_type: w })).toBe("self_employed");
    }
    expect(earningTypeOf(null)).toBe("self_employed");
  });
});

describe("workTypeForEarningType", () => {
  it("makes employees employed", () => {
    expect(workTypeForEarningType("employee", "freelancer")).toBe("employed");
  });

  it("keeps a self-employed work type already picked", () => {
    expect(workTypeForEarningType("self_employed", "contractor")).toBe("contractor");
    expect(workTypeForEarningType("employer", "sole")).toBe("sole");
  });

  it("clears employed rather than guessing which kind of self-employed", () => {
    expect(workTypeForEarningType("self_employed", "employed")).toBeNull();
    expect(workTypeForEarningType("self_employed", null)).toBeNull();
  });
});

describe("parseFlags", () => {
  it("is all off when unset, as in production", () => {
    expect(parseFlags(undefined).size).toBe(0);
    expect(parseFlags("").size).toBe(0);
  });

  it("reads a comma list and ignores unknown names", () => {
    const f = parseFlags(" phase2_roles , nonsense");
    expect([...f]).toEqual(["phase2_roles"]);
  });

  it("turns on the foundations for employee or company screens", () => {
    expect(parseFlags("phase2_employee").has("phase2_roles")).toBe(true);
    expect(parseFlags("phase2_company").has("phase2_roles")).toBe(true);
  });
});
