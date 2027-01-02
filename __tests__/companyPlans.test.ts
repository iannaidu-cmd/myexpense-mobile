import { formatStorePrice, upgradeNeed } from "@/lib/companyPlans";

// Test fixtures only: made-up store products shaped like RevenueCat's, so the
// sums can be checked. The app itself never holds prices.
const pkg = (identifier: string, price: number) =>
  ({ identifier, product: { price, priceString: `R${price.toFixed(2)}`, currencyCode: "ZAR" } }) as any;
const offering = {
  availablePackages: [pkg("starter_monthly", 100), pkg("growth_monthly", 250), pkg("plus_monthly", 400)],
} as any;

describe("upgradeNeed (A6)", () => {
  it("is the full price of the plan needed when there is no plan yet", () => {
    const n = upgradeNeed(offering, null, "growth", "monthly");
    expect(n.extra).toBe(250);
    expect(n.needPrice).toBe("R250.00");
  });

  it("is the difference from the current plan", () => {
    expect(upgradeNeed(offering, "starter", "growth", "monthly").extra).toBe(150);
    expect(upgradeNeed(offering, "growth", "plus", "monthly").extra).toBe(150);
  });

  it("never goes below zero", () => {
    expect(upgradeNeed(offering, "plus", "growth", "monthly").extra).toBe(0);
  });

  it("has no amounts until the store products load", () => {
    const n = upgradeNeed(null, "starter", "growth", "monthly");
    expect(n.extra).toBeNull();
    expect(n.needPrice).toBeNull();
  });

  it("has no extra cost when the current plan's product is missing", () => {
    expect(upgradeNeed(offering, "starter", "growth", "annual").extra).toBeNull();
  });
});

describe("formatStorePrice", () => {
  it("writes rands the South African way", () => {
    expect(formatStorePrice(150, "ZAR")).toMatch(/^R150[.,]00$/);
  });
});
