import { easterSunday, isBusinessDay, isoDay, lastBusinessDayOnOrBefore, publicHolidays } from "@/lib/publicHolidays";
import { daysUntil, sarsDatesFor } from "@/lib/sarsDates";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("public holidays", () => {
  it("works out Easter", () => {
    expect(isoDay(easterSunday(2026))).toBe("2026-04-05");
    expect(isoDay(easterSunday(2027))).toBe("2027-03-28");
    expect(isoDay(easterSunday(2028))).toBe("2028-04-16");
  });

  it("includes Good Friday and Family Day", () => {
    const h = publicHolidays(2027);
    expect(h.has("2027-03-26")).toBe(true); // Good Friday
    expect(h.has("2027-03-29")).toBe(true); // Family Day
  });

  it("moves a Sunday holiday to the Monday", () => {
    // Human Rights Day, 21 Mar 2027, is a Sunday.
    expect(publicHolidays(2027).has("2027-03-22")).toBe(true);
    // Day of Goodwill, 26 Dec 2027, is a Sunday.
    expect(publicHolidays(2027).has("2027-12-27")).toBe(true);
  });

  it("has the twelve holidays plus a Monday for each one on a Sunday", () => {
    // 2026: only Women's Day (9 Aug) is on a Sunday, so 10 Aug is added.
    const h = publicHolidays(2026);
    expect(h.size).toBe(13);
    expect(h.has("2026-08-10")).toBe(true);
  });
});

describe("last business day", () => {
  it("keeps a weekday that isn't a holiday", () => {
    expect(isoDay(lastBusinessDayOnOrBefore(d(2027, 8, 31)))).toBe("2027-08-31"); // Tuesday
  });

  it("moves a Sunday back to the Friday", () => {
    // 28 Feb 2027 is a Sunday: the 2nd provisional payment is due 26 Feb.
    expect(isoDay(lastBusinessDayOnOrBefore(d(2027, 2, 28)))).toBe("2027-02-26");
  });

  it("moves past a public holiday", () => {
    // 29 Mar 2027 is Family Day (Monday): back past the weekend and Good Friday.
    expect(isoDay(lastBusinessDayOnOrBefore(d(2027, 3, 29)))).toBe("2027-03-25");
  });

  it("knows weekends and holidays aren't business days", () => {
    expect(isBusinessDay(d(2026, 12, 16))).toBe(false); // Day of Reconciliation
    expect(isBusinessDay(d(2026, 12, 12))).toBe(false); // Saturday
    expect(isBusinessDay(d(2026, 12, 11))).toBe(true); // Friday
  });
});

describe("sarsDatesFor: self-employed (provisional taxpayer)", () => {
  const list = sarsDatesFor({ earningType: "self_employed", today: d(2026, 12, 10) });

  it("lists the dates in the design, in order", () => {
    expect(ids(list)).toEqual([
      "itr12-prov-2026",
      "irp6-2-2026",
      "year-end-2026",
      "irp6-1-2027",
      "irp6-3-2026",
    ]);
  });

  it("uses the moved and announced dates", () => {
    const byId = Object.fromEntries(list.map((x) => [x.id, isoDay(x.date!)]));
    expect(byId["itr12-prov-2026"]).toBe("2027-01-22");
    expect(byId["irp6-2-2026"]).toBe("2027-02-26");
    expect(byId["year-end-2026"]).toBe("2027-02-28");
    expect(byId["irp6-1-2027"]).toBe("2027-08-31");
    expect(byId["irp6-3-2026"]).toBe("2027-09-30");
  });

  it("counts the days left", () => {
    expect(daysUntil(list[0].date!, d(2026, 12, 10))).toBe(43);
  });

  it("includes today's date and drops ones that have passed", () => {
    const onTheDay = sarsDatesFor({ earningType: "self_employed", today: d(2027, 2, 26) });
    expect(onTheDay[0].id).toBe("irp6-2-2026");
    expect(ids(onTheDay)).not.toContain("itr12-prov-2026");
  });
});

describe("sarsDatesFor: employee", () => {
  const list = sarsDatesFor({ earningType: "employee", today: d(2026, 12, 10) });

  it("has no provisional payments", () => {
    expect(list.some((x) => x.id.startsWith("irp6"))).toBe(false);
  });

  it("lists year end and the employer's IRP5 date, then unconfirmed filing dates", () => {
    expect(ids(list)).toEqual(["year-end-2026", "emp501-2027", "auto-assess-2027", "itr12-2027"]);
    expect(list[2].date).toBeNull();
    expect(list[3].date).toBeNull();
  });

  it("adds the provisional dates when they have side income", () => {
    const side = sarsDatesFor({ earningType: "employee", hasSideIncome: true, today: d(2026, 12, 10) });
    expect(ids(side)).toEqual(
      expect.arrayContaining(["irp6-2-2026", "irp6-1-2027", "irp6-3-2026", "itr12-prov-2026", "emp501-2027"]),
    );
  });
});
