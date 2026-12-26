import {
  allowanceTypeForCode,
  answeredFor,
  canClaimTravel,
  employeeKeepsLogbook,
  travelClaim,
  travelResult,
  type TravelAnswers,
} from "@/lib/travelCheck";
import { vehicleLogbook } from "@/lib/vehicleClaim";

const YEAR = "2026/27";
const answers = (a: Partial<TravelAnswers>): TravelAnswers => ({
  allowance: "none",
  commissionOverHalf: false,
  hasCompanyCar: false,
  taxYear: YEAR,
  ...a,
});

describe("travelResult (B2)", () => {
  it("a fixed or reimbursive allowance may claim", () => {
    expect(travelResult(answers({ allowance: "fixed" }))).toBe("claim");
    expect(travelResult(answers({ allowance: "reimbursive" }))).toBe("claim");
  });
  it("commission over half may claim without an allowance", () => {
    expect(travelResult(answers({ allowance: "none", commissionOverHalf: true }))).toBe("claim");
  });
  it("kilometres paid back without tax has nothing more to claim", () => {
    expect(travelResult(answers({ allowance: "km_only" }))).toBe("km_only");
  });
  it("a company car with no allowance is the company car result", () => {
    expect(travelResult(answers({ hasCompanyCar: true }))).toBe("company_car");
  });
  it("nothing at all is no travel claim", () => {
    expect(travelResult(answers({}))).toBe("none");
  });
});

describe("answers per tax year", () => {
  it("answers from another tax year count as not answered", () => {
    expect(answeredFor(answers({ taxYear: "2025/26" }), YEAR)).toBe(false);
    expect(canClaimTravel(answers({ allowance: "fixed", taxYear: "2025/26" }), YEAR)).toBe(false);
  });
  it("a missing answer counts as not answered", () => {
    expect(answeredFor(answers({ hasCompanyCar: null }), YEAR)).toBe(false);
  });
  it("Track stays until the check is done, then follows the result", () => {
    expect(employeeKeepsLogbook(null, YEAR)).toBe(false);
    expect(employeeKeepsLogbook(answers({ allowance: "fixed" }), YEAR)).toBe(true);
    expect(employeeKeepsLogbook(answers({ hasCompanyCar: true }), YEAR)).toBe(true);
    expect(employeeKeepsLogbook(answers({ allowance: "km_only" }), YEAR)).toBe(false);
    expect(employeeKeepsLogbook(answers({}), YEAR)).toBe(false);
  });
  it("maps IRP5 codes to question 1", () => {
    expect(allowanceTypeForCode("3701")).toBe("fixed");
    expect(allowanceTypeForCode("3702")).toBe("reimbursive");
    expect(allowanceTypeForCode("3703")).toBe("km_only");
    expect(allowanceTypeForCode(null)).toBeNull();
  });
});

describe("travelClaim (B5, actual costs only)", () => {
  const trips = [{ vehicle_id: "v1", distance_km: 4000 }];
  const finalReadings = [{ vehicleId: "v1", openingKm: 10000, closingKm: 20000, updatedAt: "2027-03-01T08:00:00Z" }];
  // Employees load the logbook with claimsVehicleCosts = false; travelClaim switches it on.
  const logbook = vehicleLogbook(trips, finalReadings, false, YEAR);
  const expenses = [
    { category: "Vehicle Expenses", amount: 30000, vehicle_id: "v1" },
    { category: "Vehicle Expenses", amount: 6000, gross_amount: 20000, vehicle_id: "v1" }, // full cost is used
    { category: "Stationery", amount: 999 },
  ];

  it("is car costs × work km ÷ odometer km", () => {
    const c = travelClaim(expenses, logbook, [{ travelAllowanceCode: "3701", travelAllowance: 100000 }], false);
    expect(c.carCosts).toBe(50000);
    expect(c.workShare).toBeCloseTo(0.4);
    expect(c.workKm).toBe(4000);
    expect(c.totalKm).toBe(10000);
    expect(c.beforeCap).toBe(20000);
    expect(c.claim).toBe(20000);
    expect(c.capped).toBe(false);
    expect(c.isEstimate).toBe(false);
  });

  it("is capped at the taxable allowance (3701 + 3702, not 3703)", () => {
    const c = travelClaim(
      expenses,
      logbook,
      [
        { travelAllowanceCode: "3701", travelAllowance: 9000 },
        { travelAllowanceCode: "3702", travelAllowance: 3000 },
        { travelAllowanceCode: "3703", travelAllowance: 50000 },
      ],
      false,
    );
    expect(c.allowance).toBe(12000);
    expect(c.allowanceCodes).toEqual(["3701", "3702"]);
    expect(c.claim).toBe(12000);
    expect(c.capped).toBe(true);
  });

  it("claims R0 with no allowance captured, unless commission", () => {
    expect(travelClaim(expenses, logbook, [], false).claim).toBe(0);
    const commission = travelClaim(expenses, logbook, [], true);
    expect(commission.cap).toBeNull();
    expect(commission.claim).toBe(20000);
  });

  it("claims R0 until the odometer readings are in", () => {
    const none = vehicleLogbook(trips, [], false, YEAR);
    const c = travelClaim(expenses, none, [{ travelAllowanceCode: "3701", travelAllowance: 100000 }], false);
    expect(c.workShare).toBeNull();
    expect(c.claim).toBe(0);
  });

  it("is an estimate while the latest reading is from before the year ended", () => {
    const early = vehicleLogbook(trips, [{ ...finalReadings[0], updatedAt: "2026-11-01T08:00:00Z" }], false, YEAR);
    expect(travelClaim(expenses, early, [], true).isEstimate).toBe(true);
  });

  it("leaves out the wear and tear row", () => {
    const withWear = [...expenses, { category: "Vehicle Expenses", amount: 8000, wear_and_tear_vehicle_id: "v1" }];
    expect(travelClaim(withWear, logbook, [], true).carCosts).toBe(50000);
  });
});

describe("travelWearAndTear (SARS travel allowance rule)", () => {
  const { travelWearAndTear } = require("@/lib/travelCheck");
  it("is cost ÷ 7 for a full year", () => {
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: "2024-03-01" }, "2026/27")).toBe(50000);
  });
  it("caps the cost at the year's limit (R920 000 for 2026/27, R800 000 for 2025/26)", () => {
    const car = { id: "v", purchasePrice: 1400000, acquiredDate: "2024-03-01" };
    expect(travelWearAndTear(car, "2026/27")).toBeCloseTo(920000 / 7, 2);
    expect(travelWearAndTear(car, "2025/26")).toBeCloseTo(800000 / 7, 2);
  });
  it("is pro rata in the year bought (the month bought counts)", () => {
    // Bought December 2026: Dec, Jan, Feb = 3 months.
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: "2026-12-15" }, "2026/27")).toBe(12500);
  });
  it("stops after seven years", () => {
    // Bought March 2019: 84 months used by the end of February 2026.
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: "2019-03-01" }, "2026/27")).toBe(0);
  });
  it("only the months left in the seventh year count", () => {
    // Bought December 2019: 3 + 72 = 75 months before 2026/27, 9 left.
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: "2019-12-01" }, "2026/27")).toBe(37500);
  });
  it("is 0 without a price or date, or after a sale", () => {
    expect(travelWearAndTear({ id: "v", purchasePrice: null, acquiredDate: "2024-03-01" }, "2026/27")).toBe(0);
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: null }, "2026/27")).toBe(0);
    expect(travelWearAndTear({ id: "v", purchasePrice: 350000, acquiredDate: "2023-03-01", soldDate: "2025-06-01" }, "2026/27")).toBe(0);
  });
  it("adds the work share of wear and tear to the claim", () => {
    const logbook = vehicleLogbook(
      [{ vehicle_id: "v1", distance_km: 4000 }],
      [{ vehicleId: "v1", openingKm: 10000, closingKm: 20000, updatedAt: "2027-03-01T08:00:00Z" }],
      false,
      YEAR,
    );
    const c = travelClaim([], logbook, [], true, [{ id: "v1", purchasePrice: 350000, acquiredDate: "2024-03-01" }], YEAR);
    expect(c.wearAndTear).toBe(50000);
    expect(c.claim).toBe(20000);
    const missing = travelClaim([], logbook, [], true, [{ id: "v1", purchasePrice: null, acquiredDate: null }], YEAR);
    expect(missing.vehiclesMissingPrice).toEqual(["v1"]);
  });
});
