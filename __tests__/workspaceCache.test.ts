// A personal load still running when the owner's company opens must not
// leave personal figures in the cache for the company to read (Home showed
// personal income as the company's for a moment, 2 Jan 2027).

type Row = { amount: number; vat_amount: number | null };

describe("income totals across a workspace switch", () => {
  it("never reads a personal total back for the company", async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock("@/lib/featureFlags", () => ({ isEnabled: () => true }));
      // Each query answers with rows for the workspace it was built for, when
      // the test releases it.
      const pending: { filter: string | null; resolve: () => void }[] = [];
      const rowsFor = (companyId: string | null): Row[] =>
        companyId ? [] : [{ amount: 1000, vat_amount: null }];
      jest.doMock("@/lib/allRows", () => ({
        allRows: (q: { companyId: string | null }) =>
          new Promise((resolve) => {
            pending.push({ filter: q.companyId, resolve: () => resolve({ data: rowsFor(q.companyId), error: null }) });
          }),
      }));
      jest.doMock("@/lib/supabase", () => {
        const query = (companyId: string | null = null): any => ({
          companyId,
          select: () => query(companyId),
          eq: () => query(companyId),
          filter: (_col: string, _op: string, value: string | null) => query(value),
        });
        return { supabase: { from: () => query() } };
      });
      const ws = require("@/lib/workspace");
      const { incomeService } = require("@/services/incomeService");

      // Personal load starts, then the company opens before it finishes.
      const personal = incomeService.getTotals("u1", "2027");
      ws.setActiveCompanyId("c1");
      pending[0].resolve();
      expect((await personal).totalIncome).toBe(1000);

      // The company load must query again, not reuse the personal total.
      const company = incomeService.getTotals("u1", "2027");
      expect(pending).toHaveLength(2);
      expect(pending[1].filter).toBe("c1");
      pending[1].resolve();
      expect((await company).totalIncome).toBe(0);

      // Back to personal: reads the personal rows again.
      ws.setActiveCompanyId(null);
      const again = incomeService.getTotals("u1", "2027");
      expect(pending).toHaveLength(3);
      pending[2].resolve();
      expect((await again).totalIncome).toBe(1000);
    });
  });

  it("tags cache keys by workspace", () => {
    jest.isolateModules(() => {
      jest.doMock("@/lib/featureFlags", () => ({ isEnabled: () => true }));
      const ws = require("@/lib/workspace");
      expect(ws.workspaceCacheTag()).toBe("ws=personal");
      ws.setActiveCompanyId("c1");
      expect(ws.workspaceCacheTag()).toBe("ws=c1");
    });
  });

  it("is always personal in store builds", () => {
    jest.isolateModules(() => {
      jest.doMock("@/lib/featureFlags", () => ({ isEnabled: () => false }));
      const ws = require("@/lib/workspace");
      ws.setActiveCompanyId("c1");
      expect(ws.workspaceCacheTag()).toBe("ws=personal");
    });
  });
});
