import {
  ageOn,
  etiForFullMonthPay,
  etiForMonth,
  etiTotal,
  monthEnd,
  monthsEmployedIn,
  type EtiEmployee,
} from "@/lib/eti";

const base: EtiEmployee = {
  full_name: "Test",
  date_of_birth: "2002-05-10",
  start_date: "2026-03-01",
  end_date: null,
  monthly_pay: 4800,
  hours_a_month: 160,
  has_valid_id: true,
  is_connected_person: false,
  paid_minimum_wage: true,
  works_in_sez: false,
};

describe("SARS ETI table from 1 April 2025", () => {
  it("first 12 months", () => {
    expect(etiForFullMonthPay(2000, "first")).toBe(1200);
    expect(etiForFullMonthPay(2500, "first")).toBe(1500);
    expect(etiForFullMonthPay(5499.99, "first")).toBe(1500);
    expect(etiForFullMonthPay(6500, "first")).toBe(750);
    expect(etiForFullMonthPay(7499, "first")).toBe(0.75);
    expect(etiForFullMonthPay(7500, "first")).toBe(0);
  });

  it("next 12 months", () => {
    expect(etiForFullMonthPay(2000, "second")).toBe(600);
    expect(etiForFullMonthPay(4000, "second")).toBe(750);
    expect(etiForFullMonthPay(6500, "second")).toBe(375);
    expect(etiForFullMonthPay(7500, "second")).toBe(0);
  });
});

describe("dates", () => {
  it("month end and age", () => {
    expect(monthEnd(2027, 2)).toBe("2027-02-28");
    expect(monthEnd(2028, 2)).toBe("2028-02-29");
    expect(ageOn("2002-05-10", "2027-05-09")).toBe(24);
    expect(ageOn("2002-05-10", "2027-05-10")).toBe(25);
  });

  it("months employed counts the start month as 1", () => {
    expect(monthsEmployedIn("2026-03-15", 2026, 3)).toBe(1);
    expect(monthsEmployedIn("2026-03-15", 2027, 2)).toBe(12);
    expect(monthsEmployedIn("2026-03-15", 2027, 3)).toBe(13);
    expect(monthsEmployedIn("2026-03-15", 2026, 2)).toBe(0);
  });
});

describe("etiForMonth", () => {
  it("qualifying employee in the first year", () => {
    const r = etiForMonth(base, 2026, 12);
    expect(r.qualifies).toBe(true);
    expect(r.amount).toBe(1500);
    expect(r.period).toBe("first");
  });

  it("second year pays the lower amount", () => {
    expect(etiForMonth(base, 2027, 3).amount).toBe(750);
  });

  it("stops after 24 months", () => {
    const r = etiForMonth(base, 2028, 3);
    expect(r.qualifies).toBe(false);
    expect(r.reason).toBe("Past the first 24 months");
  });

  it("older than 29 does not qualify", () => {
    const r = etiForMonth({ ...base, date_of_birth: "1990-01-01" }, 2026, 12);
    expect(r.qualifies).toBe(false);
    expect(r.reason).toBe("Older than 29");
  });

  it("fewer than 160 hours grosses up then scales down", () => {
    // R2,000 for 80 hours is R4,000 for 160 hours: R1,500, then half.
    const r = etiForMonth({ ...base, monthly_pay: 2000, hours_a_month: 80 }, 2026, 12);
    expect(r.amount).toBe(750);
  });

  it("connected person, no ID or below minimum wage never qualify", () => {
    expect(etiForMonth({ ...base, is_connected_person: true }, 2026, 12).qualifies).toBe(false);
    expect(etiForMonth({ ...base, has_valid_id: false }, 2026, 12).qualifies).toBe(false);
    expect(etiForMonth({ ...base, paid_minimum_wage: false }, 2026, 12).qualifies).toBe(false);
  });

  it("not employed that month", () => {
    expect(etiForMonth({ ...base, end_date: "2026-06-30" }, 2026, 12).qualifies).toBe(false);
    expect(etiForMonth(base, 2026, 2).qualifies).toBe(false);
  });

  it("totals the month", () => {
    const t = etiTotal([base, { ...base, date_of_birth: "1980-01-01" }, { ...base, monthly_pay: 6500 }], 2026, 12);
    expect(t).toEqual({ total: 2250, qualifying: 2 });
  });
});
