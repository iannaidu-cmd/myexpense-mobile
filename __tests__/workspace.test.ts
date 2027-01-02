// Without phase2_company (store builds), the workspace is always personal,
// so every expense and income query keeps reading company_id IS NULL.
import { getActiveCompanyId, setActiveCompanyId, workspaceCompanyId, workspaceOp, workspaceValue } from "@/lib/workspace";

describe("workspace without the company flag", () => {
  it("stays personal even if a company is set", () => {
    setActiveCompanyId("c1");
    expect(getActiveCompanyId()).toBeNull();
    expect(workspaceOp()).toBe("is");
    expect(workspaceValue()).toBeNull();
    expect(workspaceCompanyId()).toBeNull();
  });
});

describe("workspace with the company flag", () => {
  it("filters to the open company and tags new records", () => {
    jest.isolateModules(() => {
      jest.doMock("@/lib/featureFlags", () => ({ isEnabled: () => true }));
      const ws = require("@/lib/workspace");
      expect(ws.workspaceOp()).toBe("is");
      ws.setActiveCompanyId("c1");
      expect(ws.workspaceOp()).toBe("eq");
      expect(ws.workspaceValue()).toBe("c1");
      expect(ws.workspaceCompanyId()).toBe("c1");
      ws.setActiveCompanyId(null);
      expect(ws.workspaceOp()).toBe("is");
    });
  });
});
