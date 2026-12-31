import { SARS_STEP_ROWS } from "@/lib/taxBreaks";
import { SARS_GUIDES, nextProvisionalPayment, trailing12VatTurnover, vatPosition, type SarsGuideId } from "@/lib/sarsGuides";
import { VAT_COMPULSORY_THRESHOLD, VAT_VOLUNTARY_THRESHOLD } from "@/lib/vat";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("SARS guides", () => {
  it.each(Object.keys(SARS_GUIDES) as SarsGuideId[])("%s is plain, complete and sourced", (id) => {
    const g = SARS_GUIDES[id];
    const text = [g.title, g.intro, ...g.rules, ...g.steps, g.other ?? "", ...g.notes].join(" ");
    expect(text).not.toMatch(/undefined|NaN|null/);
    expect(text).not.toMatch(/\u2014/);
    expect(text).not.toMatch(/[Ss]ection \d/);
    expect(g.url).toMatch(/^https:\/\/www\.sars\.gov\.za\//);
    expect(g.steps.length).toBeGreaterThan(2);
  });

  it("every guide on the list exists", () => {
    for (const r of SARS_STEP_ROWS) expect(SARS_GUIDES[r.id]).toBeDefined();
  });

  it("VAT uses the app's thresholds", () => {
    const rules = SARS_GUIDES.vat.rules.join(" ");
    expect(rules).toContain(`R${VAT_COMPULSORY_THRESHOLD / 1_000_000} million`);
    expect(rules).toContain("R120 000");
  });
});

describe("VAT position", () => {
  it("follows the registration status and the 12-month income", () => {
    expect(vatPosition(true, 0)).toBe("registered");
    expect(vatPosition(false, VAT_COMPULSORY_THRESHOLD + 1)).toBe("must");
    expect(vatPosition(false, VAT_COMPULSORY_THRESHOLD)).toBe("may");
    expect(vatPosition(false, VAT_VOLUNTARY_THRESHOLD + 1)).toBe("may");
    expect(vatPosition(false, VAT_VOLUNTARY_THRESHOLD)).toBe("not_yet");
  });

  it("counts only business income in the last 12 months, without VAT", () => {
    const today = new Date(2026, 11, 31);
    const total = trailing12VatTurnover(
      [
        { date: "2026-06-01", amount: 115_000, vat_amount: 15_000, source: "Consulting" },
        { date: "2026-07-01", amount: 300_000, source: "Income of Employment (Salary / Wage)" },
        { date: "2025-06-01", amount: 50_000, source: "Consulting" },
      ],
      today,
    );
    expect(total).toBe(100_000);
  });
});

describe("next provisional tax payment", () => {
  it("is 31 August, then the end of February, off weekends", () => {
    expect(ymd(nextProvisionalPayment(new Date(2026, 7, 1)).due)).toBe("2026-08-31");
    // 28 Feb 2027 is a Sunday.
    expect(ymd(nextProvisionalPayment(new Date(2026, 11, 31)).due)).toBe("2027-02-26");
    expect(nextProvisionalPayment(new Date(2026, 11, 31)).which).toBe("second");
    expect(ymd(nextProvisionalPayment(new Date(2027, 1, 27)).due)).toBe("2027-08-31");
  });
});
