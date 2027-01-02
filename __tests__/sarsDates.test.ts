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

describe("returns a self-employed person must file", () => {
  const today = new Date(2026, 7, 1); // 1 Aug 2026

  it("shows the TT03, not the ITR12, for a year on turnover tax", () => {
    const d = sarsDatesFor({ earningType: "self_employed", turnoverTaxRegisteredOn: "2025-03-01", today });
    const tt03 = d.find((x) => x.id === "tt03-2026");
    expect(tt03).toBeDefined();
    expect(tt03!.date!.getMonth()).toBe(9);
    expect(tt03!.date!.getDate()).toBe(23);
    expect(d.map((x) => x.id)).not.toContain("itr12-prov-2026");
  });

  it("keeps the ITR12 for a person not on turnover tax", () => {
    const d = sarsDatesFor({ earningType: "self_employed", today });
    expect(d.map((x) => x.id)).toContain("itr12-prov-2026");
    expect(d.map((x) => x.id)).not.toContain("tt03-2026");
  });

  it("lists VAT201 returns for a VAT-registered person", () => {
    const d = sarsDatesFor({ earningType: "self_employed", vatCategory: "B", today });
    const vat = d.filter((x) => x.id.startsWith("vat-"));
    expect(vat.length).toBeGreaterThan(0);
    expect(vat.every((x) => x.title === "VAT return (VAT201)")).toBe(true);
  });

  it("lists no VAT201 returns without a VAT category", () => {
    const d = sarsDatesFor({ earningType: "self_employed", today });
    expect(d.some((x) => x.id.startsWith("vat-"))).toBe(false);
  });
});
