import {
  ANNUAL_PRICE,
  buildNotice,
  businessDaysBetween,
  inNoticeWindow,
  isBusinessDay,
  NOTICE_MAX_BUSINESS_DAYS,
  NOTICE_MIN_BUSINESS_DAYS,
  publicHolidays,
  saDate,
} from "../../supabase/functions/_shared/renewalReminder";

describe("South African public holidays", () => {
  it("Good Friday and Family Day follow Easter", () => {
    // Easter Sunday: 5 April 2026, 28 March 2027.
    expect(publicHolidays(2026).has("2026-04-03")).toBe(true);
    expect(publicHolidays(2026).has("2026-04-06")).toBe(true);
    expect(publicHolidays(2027).has("2027-03-26")).toBe(true);
    expect(publicHolidays(2027).has("2027-03-29")).toBe(true);
  });

  it("a holiday on a Sunday moves the day off to Monday", () => {
    // Human Rights Day 2027 is Sunday 21 March.
    expect(publicHolidays(2027).has("2027-03-22")).toBe(true);
    expect(isBusinessDay("2027-03-22")).toBe(false);
  });

  it("weekends and holidays are not business days", () => {
    expect(isBusinessDay("2026-12-05")).toBe(false); // Saturday
    expect(isBusinessDay("2026-12-16")).toBe(false); // Day of Reconciliation
    expect(isBusinessDay("2026-12-17")).toBe(true);
  });
});

describe("businessDaysBetween (CPA s2(5): exclude the first day, include the last)", () => {
  it("Friday to Monday is 1", () => {
    expect(businessDaysBetween("2026-12-04", "2026-12-07")).toBe(1);
  });
  it("skips a public holiday in between", () => {
    expect(businessDaysBetween("2026-12-15", "2026-12-17")).toBe(1);
  });
  it("is 0 when the end is not after the start", () => {
    expect(businessDaysBetween("2026-12-07", "2026-12-07")).toBe(0);
    expect(businessDaysBetween("2026-12-08", "2026-12-07")).toBe(0);
  });
});

describe("notice window", () => {
  const ends = "2027-09-03";
  const days = (from: string) => businessDaysBetween(from, ends);
  const addDays = (d: string, n: number) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };

  it("opens at 80 business days and closes after 40", () => {
    let d = "2027-01-01";
    while (!inNoticeWindow(d, ends)) d = addDays(d, 1);
    expect(days(d)).toBe(NOTICE_MAX_BUSINESS_DAYS);
    while (inNoticeWindow(addDays(d, 1), ends)) d = addDays(d, 1);
    expect(days(d)).toBe(NOTICE_MIN_BUSINESS_DAYS);
  });

  it("a monthly plan is never in the window", () => {
    expect(inNoticeWindow("2026-12-02", "2027-01-02")).toBe(false);
  });
});

describe("saDate", () => {
  it("uses South African time (UTC+2)", () => {
    expect(saDate("2027-09-02T22:30:00Z")).toBe("2027-09-03");
    expect(saDate("2027-09-02T21:30:00Z")).toBe("2027-09-02");
  });
});

describe("buildNotice", () => {
  it("renewing plan: date, price, store and the four choices", () => {
    const n = buildNotice({ planEnds: "2027-09-03", willRenew: true, store: "PLAY_STORE", fullName: "First Last" });
    expect(n.subject).toBe("Your MyExpense Pro annual plan ends on 3 September 2027");
    expect(n.text).toContain("Hi First,");
    expect(n.text).toContain(`another year at ${ANNUAL_PRICE}, charged by Google Play`);
    expect(n.text).toContain("Stop it renewing: cancel in Google Play");
    expect(n.text).toContain("20 business days");
    expect(n.text).toContain("did not want it to");
    expect(n.html).toContain("Me&nbsp;&gt;&nbsp;Subscription");
    expect(n.html).toContain("078&nbsp;870&nbsp;4905");
  });

  it("renewal turned off: says it will not renew", () => {
    const n = buildNotice({ planEnds: "2027-09-03", willRenew: false, store: "APP_STORE" });
    expect(n.text).toContain("it will not renew");
    expect(n.text).toContain("Hi there,");
    expect(n.text).not.toContain("did not want it to");
  });

  it("unknown store names both stores", () => {
    const n = buildNotice({ planEnds: "2027-09-03", willRenew: null, store: null });
    expect(n.text).toContain("charged by Google Play or the App Store");
  });

  it("no em dashes in the copy", () => {
    const n = buildNotice({ planEnds: "2027-09-03", willRenew: true, store: null });
    expect(n.text).not.toMatch(/—/);
  });
});
