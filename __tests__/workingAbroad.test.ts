import { foreignEmploymentExemption } from "@/lib/workingAbroad";

describe("foreignEmploymentExemption (s10(1)(o)(ii))", () => {
  it("is tax-free with more than 183 days and more than 60 in a row", () => {
    const r = foreignEmploymentExemption({ daysAbroad: 214, longestStretch: 96, foreignIncome: 640000 });
    expect(r.qualifies).toBe(true);
    expect(r.exempt).toBe(640000);
    expect(r.overCap).toBe(0);
  });
  it("caps the tax-free part at R1.25 million", () => {
    const r = foreignEmploymentExemption({ daysAbroad: 300, longestStretch: 200, foreignIncome: 2000000 });
    expect(r.exempt).toBe(1250000);
    expect(r.overCap).toBe(750000);
  });
  it("needs MORE than 183 days and MORE than 60 in a row", () => {
    expect(foreignEmploymentExemption({ daysAbroad: 183, longestStretch: 100, foreignIncome: 1 }).qualifies).toBe(false);
    const r = foreignEmploymentExemption({ daysAbroad: 200, longestStretch: 60, foreignIncome: 500000 });
    expect(r.daysOk).toBe(true);
    expect(r.stretchOk).toBe(false);
    expect(r.exempt).toBe(0);
  });
  it("is 0 when nothing was entered", () => {
    expect(foreignEmploymentExemption({ daysAbroad: null, longestStretch: null, foreignIncome: null }).exempt).toBe(0);
  });
});
