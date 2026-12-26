import { nextVatReturn, vatReturnDue } from "@/lib/vatPeriod";
import { localISODate } from "@/lib/dateInput";

const iso = (d: Date) => localISODate(d);

describe("VAT201 due dates", () => {
  it("is the last business day of the month after the period", () => {
    // Nov–Dec 2026: 31 Jan 2027 is a Sunday, so Friday 29 Jan.
    expect(iso(vatReturnDue({ start: "2026-11-01", end: "2026-12-31" }))).toBe("2027-01-29");
    // Sep–Oct 2026: Monday 30 Nov.
    expect(iso(vatReturnDue({ start: "2026-09-01", end: "2026-10-31" }))).toBe("2026-11-30");
  });

  it("moves to the running period once the last return date has passed", () => {
    // Category B on 26 Dec 2026: Sep–Oct was due 30 Nov, so Nov–Dec is next.
    const next = nextVatReturn("B", new Date(2026, 11, 26));
    expect(next.period).toEqual({ start: "2026-11-01", end: "2026-12-31" });
    expect(iso(next.due)).toBe("2027-01-29");
  });

  it("keeps the period that just ended until its return is due", () => {
    // Category A on 15 Dec 2026: Oct–Nov ended, due 31 Dec (Thursday).
    const next = nextVatReturn("A", new Date(2026, 11, 15));
    expect(next.period).toEqual({ start: "2026-10-01", end: "2026-11-30" });
    expect(iso(next.due)).toBe("2026-12-31");
  });
});
