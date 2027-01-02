import { vat201Figures, vat201HTML, vehiclePurchaseVat, type Vat201Vehicle } from "@/lib/vat201";
import { vatInInclusive } from "@/lib/vat";

// Decision 1 (30 Dec 2026): field 14 = Equipment & Tools plus the VAT on a
// vehicle bought in the period when the VAT was claimed and can be claimed.
// Never cars, SUVs or double cabs. Everything else claimable is field 15.

const period = { start: "2027-01-01", end: "2027-02-28" };
const C = { text: "#000", textSub: "#666", border: "#ccc" };

const vehicle = (over: Partial<Vat201Vehicle>): Vat201Vehicle => ({
  label: "Bakkie",
  vehicleType: "delivery",
  purchasePrice: 230000,
  vatClaimed: true,
  acquiredDate: "2027-02-10",
  ...over,
});

const input = (vehicles: Vat201Vehicle[]) => ({
  companyName: "Co",
  vatNumber: "",
  period,
  periodLabel: "January and February 2027",
  income: [],
  expenses: [
    { amount: 11500, vat_amount: 1500, category: "Equipment & Tools", is_deductible: true },
    { amount: 2300, vat_amount: 300, category: "Rent", is_deductible: true },
  ],
  vehicles,
  assetsSold: [],
  generatedOn: "30 Dec 2026",
});

describe("VAT201 field 14: vehicle purchases", () => {
  it("adds a delivery vehicle or motorcycle bought in the period, VAT claimed", () => {
    expect(vehiclePurchaseVat(vehicle({}), period)).toBe(vatInInclusive(230000));
    expect(vehiclePurchaseVat(vehicle({ vehicleType: "motorcycle", purchasePrice: 23000 }), period)).toBe(vatInInclusive(23000));
    const f = vat201Figures(input([vehicle({})]) as any);
    expect(f.field14).toBe(Math.round((1500 + vatInInclusive(230000)) * 100) / 100);
    expect(f.field15).toBe(300);
    expect(f.field19).toBe(Math.round((f.field14 + f.field15) * 100) / 100);
  });

  it("never includes cars, SUVs or double cabs, even with VAT claimed", () => {
    expect(vehiclePurchaseVat(vehicle({ vehicleType: "passenger" }), period)).toBe(0);
    expect(vehiclePurchaseVat(vehicle({ vehicleType: "double_cab" }), period)).toBe(0);
    const f = vat201Figures(input([vehicle({ vehicleType: "passenger" }), vehicle({ vehicleType: "double_cab" })]) as any);
    expect(f.field14).toBe(1500);
    expect(f.vehiclesBought).toEqual([]);
  });

  it("leaves out a vehicle bought outside the period, without VAT claimed, or with no price or date", () => {
    expect(vehiclePurchaseVat(vehicle({ acquiredDate: "2026-12-31" }), period)).toBe(0);
    expect(vehiclePurchaseVat(vehicle({ acquiredDate: "2027-03-01" }), period)).toBe(0);
    expect(vehiclePurchaseVat(vehicle({ vatClaimed: false }), period)).toBe(0);
    expect(vehiclePurchaseVat(vehicle({ purchasePrice: null }), period)).toBe(0);
    expect(vehiclePurchaseVat(vehicle({ acquiredDate: null }), period)).toBe(0);
  });

  it("counts the first and last day of the period", () => {
    expect(vehiclePurchaseVat(vehicle({ acquiredDate: "2027-01-01" }), period)).toBeGreaterThan(0);
    expect(vehiclePurchaseVat(vehicle({ acquiredDate: "2027-02-28" }), period)).toBeGreaterThan(0);
  });

  it("puts no item in both fields", () => {
    const f = vat201Figures(input([vehicle({})]) as any);
    const claimable = 1500 + 300 + vatInInclusive(230000);
    expect(Math.round((f.field14 + f.field15) * 100) / 100).toBe(Math.round(claimable * 100) / 100);
  });

  it("says which vehicle is in field 14", () => {
    const html = vat201HTML(input([vehicle({})]) as any, C);
    expect(html).toContain("VAT on buying Bakkie");
  });

  it("works with no vehicles passed", () => {
    const { vehicles, ...rest } = input([]);
    expect(vat201Figures(rest as any).field14).toBe(1500);
  });
});
