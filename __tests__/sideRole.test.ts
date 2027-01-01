// A company owner can also be a director and an employee of their company.
const mockFlags = new Set<string>();
jest.mock("@/lib/featureFlags", () => ({ isEnabled: (f: string) => mockFlags.has(f) }));

import { sideRole, sideRoleOf } from "@/lib/roles";

const ALL = ["phase2_roles", "phase2_employee", "phase2_company", "phase2_breaks"];

describe("sideRole", () => {
  beforeEach(() => { mockFlags.clear(); ALL.forEach((f) => mockFlags.add(f)); });

  it("makes a paid owner an employee on their own side", () => {
    expect(sideRole("employer", true, false)).toBe("employee");
  });

  it("keeps the owner the employer with their company open", () => {
    expect(sideRole("employer", true, true)).toBe("employer");
  });

  it("leaves an owner who is not paid a salary as they were", () => {
    expect(sideRole("employer", false, false)).toBe("employer");
  });

  it("never changes employees or the self-employed", () => {
    expect(sideRole("employee", false, false)).toBe("employee");
    expect(sideRole("self_employed", true, false)).toBe("self_employed");
  });

  it("does nothing in builds without the employee screens (the live app)", () => {
    mockFlags.delete("phase2_employee");
    expect(sideRole("employer", true, false)).toBe("employer");
    mockFlags.clear();
    expect(sideRole("employer", true, false)).toBe("self_employed");
    expect(sideRole("employee", false, false)).toBe("employee");
  });

  it("reads the profile row", () => {
    expect(sideRoleOf({ earning_type: "employer", paid_by_own_company: true }, false)).toBe("employee");
    expect(sideRoleOf({ earning_type: "employer", paid_by_own_company: null }, false)).toBe("employer");
    expect(sideRoleOf({ earning_type: null, work_type: "employed" }, false)).toBe("employee");
  });
});
