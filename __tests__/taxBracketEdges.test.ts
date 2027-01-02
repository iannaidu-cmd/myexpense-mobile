import { computeGrossTax, taxDataForYear } from "@/lib/taxRules";

// Rates Bill B34B-2026 fixed a R1 gap between brackets in the bill's wording.
// The app's table has no gap: each bracket starts where the one before ends,
// and each bracket's base is the tax at the end of the one below.
describe("2026/27 income tax brackets have no gap", () => {
  const { brackets } = taxDataForYear("2026/27");

  it("taxes R245 101 at 26% above R245 100", () => {
    // R44 118 + 26% of R1 = R44 118.26, shown to the rand.
    expect(computeGrossTax(245100, brackets)).toBe(44118);
    expect(computeGrossTax(245101, brackets)).toBe(Math.round(44118 + 0.26));
    expect(computeGrossTax(245200, brackets)).toBe(44144);
  });

  it("each bracket's base equals the tax at the top of the one before", () => {
    for (let i = 1; i < brackets.length; i++) {
      const prev = brackets[i - 1];
      const lower = i === 1 ? 0 : brackets[i - 2].limit;
      expect(brackets[i].base).toBe(Math.round(prev.base + (prev.limit - lower) * prev.rate));
      expect(computeGrossTax(prev.limit, brackets)).toBe(brackets[i].base);
      expect(computeGrossTax(prev.limit + 100, brackets)).toBe(Math.round(brackets[i].base + 100 * brackets[i].rate));
    }
  });
});
