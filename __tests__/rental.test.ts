import { RENTAL_CATEGORY } from "@/constants/categories";
import { buildExpenditure, itr12FieldFor } from "@/lib/itr12Summary";
import {
  buildRental,
  NOT_LINKED_NAME,
  propertyNameError,
  RENTAL_COST_TYPES,
  RENTAL_FIELDS,
  rentalCostsTotal,
  rentalResultLabel,
} from "@/lib/rental";
import { validateCategory } from "@/lib/validation";

const props = [
  { id: "p1", name: "Flat in Durban" },
  { id: "p2", name: "Cottage" },
];
const cost = (field: string, amount: number, propertyId: string | null = "p1", notes?: string) => ({
  amount,
  category: RENTAL_CATEGORY,
  sars_field: field,
  rental_property_id: propertyId,
  notes,
  vendor: "Flat in Durban",
  is_deductible: true,
  vat_amount: null,
});
const rent = (amount: number, propertyId: string | null = "p1") => ({
  amount, vat_amount: 0, source: "Rental Income", rental_property_id: propertyId,
});

describe("rental property (extra 2)", () => {
  it("lists every SARS rental field once, and every cost type maps to one", () => {
    expect(RENTAL_FIELDS).toHaveLength(10);
    expect(new Set(RENTAL_COST_TYPES.map((t) => t.field)).size).toBe(RENTAL_FIELDS.length);
  });

  it("works out rent less costs per property, in SARS field order", () => {
    const [s] = buildRental(props, [rent(8000), rent(8000)], [
      cost("Insurance", 450.4), cost("Interest / Finance Charges", 3000), cost("Levies Paid", 1200),
    ]);
    expect(s.name).toBe("Flat in Durban");
    expect(s.incomeRands).toBe(16000);
    expect(s.rows.map((r) => r.field)).toEqual(["Interest / Finance Charges", "Levies Paid", "Insurance"]);
    expect(s.totalRands).toBe(4650);
    expect(s.resultRands).toBe(11350);
  });

  it("shows a loss when costs are more than rent", () => {
    const [s] = buildRental(props, [rent(1000)], [cost("Repairs / Maintenance", 2500)]);
    expect(s.resultRands).toBe(-1500);
    expect(rentalResultLabel(s.resultRands)).toBe("R 1 500 loss");
    expect(rentalResultLabel(12345)).toBe("R 12 345 profit");
  });

  it("leaves out properties with nothing in the year", () => {
    const sections = buildRental(props, [rent(500, "p2")], []);
    expect(sections.map((s) => s.name)).toEqual(["Cottage"]);
  });

  it("groups rent not linked to a property, including from a deleted property", () => {
    const sections = buildRental(props, [rent(700, null), rent(300, "gone")], [cost("Other", 100, null, "Advertising")]);
    expect(sections).toHaveLength(1);
    expect(sections[0].name).toBe(NOT_LINKED_NAME);
    expect(sections[0].incomeRands).toBe(1000);
    expect(sections[0].otherDescription).toBe("Advertising");
  });

  it("describes Other costs and ignores income that is not rent", () => {
    const [s] = buildRental(
      props,
      [rent(100), { amount: 9999, vat_amount: 0, source: "Fees from Companies / CC for Services Rendered", rental_property_id: null }],
      [cost("Other", 50, "p1", "advertising"), cost("Other", 60, "p1", "Legal fees")],
    );
    expect(s.incomeRands).toBe(100);
    expect(s.otherDescription).toBe("Advertising, legal fees");
  });

  it("takes rental costs out of the business section", () => {
    const exp = buildExpenditure([cost("Insurance", 500) as any, { amount: 200, category: "Insurance", is_deductible: true } as any], false);
    expect(exp.totalRands).toBe(200);
    expect(itr12FieldFor(cost("Levies Paid", 10) as any)).toBe("Rental: Levies Paid");
  });

  it("totals rental costs for the estimate", () => {
    expect(rentalCostsTotal([cost("Insurance", 100), cost("Levies Paid", 50), { amount: 999, category: "Insurance" }])).toBe(150);
  });

  it("accepts the rental category when saving", () => {
    expect(validateCategory(RENTAL_CATEGORY)).toBeNull();
  });

  it("checks property names", () => {
    expect(propertyNameError("  ", props)).toMatch(/name/);
    expect(propertyNameError("cottage", props)).toMatch(/already/);
    expect(propertyNameError("Cottage", props, "p2")).toBeNull();
    expect(propertyNameError("12 Main Road", props)).toBeNull();
  });
});
