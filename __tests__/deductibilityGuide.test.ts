import { employeeGuide, employerGuide } from "@/lib/deductibilityGuide";
import { taxDataForYear } from "@/lib/taxRules";

describe("deductibility guide by role", () => {
  it("gives employees only employee items, with side income costs only when it's on", () => {
    const off = employeeGuide("2026/27", false).map((e) => e.category);
    expect(off).toEqual(expect.arrayContaining(["Travel", "Home office", "Retirement fund contributions", "Medical aid", "Donations", "Working abroad"]));
    expect(off).not.toContain("Side income costs");
    expect(off).not.toContain("Salaries and wages");
    expect(off).not.toContain("Marketing");
    expect(employeeGuide("2026/27", true).map((e) => e.category)).toContain("Side income costs");
  });

  it("uses the tax year's own figures", () => {
    const ra = (y: string) => employeeGuide(y, false).find((e) => e.category === "Retirement fund contributions")!.condition;
    expect(ra("2026/27")).toContain(`R${taxDataForYear("2026/27").raDeductionAnnualCap.toLocaleString("en-ZA")}`);
    expect(ra("2025/26")).toContain(`R${taxDataForYear("2025/26").raDeductionAnnualCap.toLocaleString("en-ZA")}`);
  });

  it("gives employers business-with-staff items and none of the employee ones", () => {
    const cats = employerGuide().map((e) => e.category);
    expect(cats).toEqual(expect.arrayContaining(["Salaries and wages", "UIF and skills levy", "Staff benefits"]));
    expect(cats).not.toContain("Medical aid");
    expect(cats).not.toContain("Working abroad");
  });

  it("never uses em dashes or section numbers in the copy", () => {
    const text = JSON.stringify([...employeeGuide("2026/27", true), ...employerGuide()]);
    expect(text).not.toMatch(/—/);
    expect(text).not.toMatch(/\bs(ection)?\s?\d+[A-Z(]/i);
  });
});
