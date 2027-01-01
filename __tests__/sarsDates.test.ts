import { sarsDatesFor } from "@/lib/sarsDates";

describe("turnover tax in the personal calendar", () => {
  const today = new Date(2027, 2, 10); // 10 Mar 2027, tax year 2027/28

  it("shows the two TT02 payments and no IRP6 or top-up for a year on turnover tax", () => {
    const d = sarsDatesFor({ earningType: "self_employed", turnoverTaxRegisteredOn: "2027-03-01", today });
    const ids = d.map((x) => x.id);
    expect(ids).toContain("tt02-1-2027");
    expect(ids).toContain("tt02-2-2027");
    expect(ids).not.toContain("irp6-1-2027");
    expect(ids).not.toContain("irp6-3-2027");
  });

  it("keeps IRP6 for a year before registration", () => {
    const d = sarsDatesFor({ earningType: "self_employed", turnoverTaxRegisteredOn: "2028-03-01", today });
    expect(d.map((x) => x.id)).toContain("irp6-1-2027");
  });

  it("ignores the date for an employee with side income", () => {
    const d = sarsDatesFor({ earningType: "employee", hasSideIncome: true, turnoverTaxRegisteredOn: "2027-03-01", today });
    expect(d.map((x) => x.id)).toContain("irp6-1-2027");
  });
});
