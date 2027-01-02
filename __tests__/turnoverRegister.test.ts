import {
  SARS_TAXPAYER_EMAIL,
  registerStatus,
  registrationDeadline,
  reminderDates,
  sarsDate,
  tt01EmailLink,
  tt01Lines,
  twoMonthsAfter,
} from "@/lib/turnoverRegister";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("turnover tax registration deadline", () => {
  it("an existing business applies before 1 March, moved off a weekend", () => {
    // 28 Feb 2027 is a Sunday, so the last day is Friday 26 Feb.
    const d = registrationDeadline(null, new Date(2026, 11, 31));
    expect(d.kind).toBe("existing");
    expect(ymd(d.due)).toBe("2027-02-26");
    expect(d.fromTaxYear).toBe("2027/28");
    expect(d.missedNewBusinessWindow).toBe(false);
  });

  it("in January and February, the next 1 March is weeks away", () => {
    const d = registrationDeadline(null, new Date(2027, 0, 10));
    expect(ymd(d.due)).toBe("2027-02-26");
    expect(d.fromTaxYear).toBe("2027/28");
  });

  it("a new business has two months from the day it started", () => {
    const d = registrationDeadline("2026-10-15", new Date(2026, 10, 1));
    expect(d.kind).toBe("new");
    expect(ymd(d.due)).toBe("2026-12-15");
    expect(d.fromTaxYear).toBe("2026/27");
  });

  it("moves a new business's last day off a weekend", () => {
    // 17 Oct 2026 is a Saturday.
    expect(ymd(registrationDeadline("2026-08-17", new Date(2026, 8, 1)).due)).toBe("2026-10-16");
  });

  it("after the two months, it falls back to the next tax year", () => {
    const d = registrationDeadline("2026-06-01", new Date(2026, 11, 31));
    expect(d.kind).toBe("existing");
    expect(d.missedNewBusinessWindow).toBe(true);
    expect(d.fromTaxYear).toBe("2027/28");
  });

  it("a business that started in an earlier year is an existing business", () => {
    const d = registrationDeadline("2024-05-01", new Date(2026, 11, 31));
    expect(d.kind).toBe("existing");
    expect(d.missedNewBusinessWindow).toBe(false);
  });

  it("two months after the 31st ends on the month's last day", () => {
    expect(ymd(twoMonthsAfter(new Date(2026, 11, 31)))).toBe("2027-02-28");
    expect(ymd(twoMonthsAfter(new Date(2027, 11, 31)))).toBe("2028-02-29");
  });
});

describe("registration status and reminders", () => {
  it("reads the status from the saved dates", () => {
    expect(registerStatus(null, null)).toBe("not_sent");
    expect(registerStatus("2026-12-31", null)).toBe("sent");
    expect(registerStatus("2026-12-31", "2027-03-01")).toBe("registered");
  });

  it("reminds 14 and 3 days before, only for dates still ahead", () => {
    const due = new Date(2027, 1, 26);
    expect(reminderDates(due, new Date(2026, 11, 31)).map((r) => ymd(r.at))).toEqual(["2027-02-12", "2027-02-23"]);
    expect(reminderDates(due, new Date(2027, 1, 20)).map((r) => r.daysBefore)).toEqual([3]);
    expect(reminderDates(due, new Date(2027, 1, 25))).toEqual([]);
  });
});

describe("TT01 details", () => {
  const base = {
    fullName: "  ",
    businessName: null,
    taxNumber: null,
    vatRegistered: false,
    vatNumber: null,
    email: null,
    phone: null,
    startedOn: null,
    inPartnership: false,
  };

  it("marks what is missing instead of inventing it", () => {
    const missing = tt01Lines(base).filter((l) => l.value == null).map((l) => l.label);
    expect(missing).toContain("Income tax reference number");
    expect(missing).toContain("Date the business started (CCYYMMDD)");
    expect(missing).toContain("Your name and surname");
  });

  it("uses SARS's date format and the partnership answer", () => {
    const lines = tt01Lines({ ...base, startedOn: "2026-06-01", inPartnership: true });
    expect(lines.find((l) => l.label.startsWith("Date"))?.value).toBe("20260601");
    expect(lines[0].value).toBe("Partnership");
    expect(sarsDate(null)).toBeNull();
  });

  it("opens an email to SARS's taxpayer address", () => {
    const link = tt01EmailLink({ fullName: "Thandi Mokoena", taxNumber: "0123456789" });
    expect(link.startsWith(`mailto:${SARS_TAXPAYER_EMAIL}?subject=`)).toBe(true);
    expect(decodeURIComponent(link)).toContain("Turnover tax registration (TT01): Thandi Mokoena, tax number 0123456789");
  });
});

describe("once the 2026 Taxation Laws Amendment Bill is law", () => {
  it("lets an existing business choose turnover tax for the year running now, before it ends", () => {
    const d = registrationDeadline(null, new Date(2027, 5, 15), true);
    expect(d.fromTaxYear).toBe("2027/28");
    expect(ymd(d.due)).toBe("2028-02-29");
  });

  it("keeps the current rule while it is off", () => {
    const d = registrationDeadline(null, new Date(2027, 5, 15));
    expect(d.fromTaxYear).toBe("2028/29");
  });
});
