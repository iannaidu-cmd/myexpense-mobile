// ─── Tax breaks for individuals (Phase 2, brief phase 6: F1, F4 to F11) ───────
// The cards on the Tax breaks screen (app/government-concessions.tsx) and
// what each detail screen (app/tax-break.tsx) says. Every amount comes from a
// named constant in lib/taxRules.ts or lib/wearAndTear.ts, never typed here.
//
// F1 groups the cards "For your business" and "For you personally": business
// first for freelancers and sole proprietors, personal first for employees.
// Only checks carry a status (the turnover tax check, F2); information cards
// have none.
// ─────────────────────────────────────────────────────────────────────────────

import { UDZ_IN_USE_BY } from "@/lib/assets";
import {
  CGT_ANNUAL_EXCLUSION,
  CGT_PRIMARY_RESIDENCE_EXCLUSION,
  DONATIONS_TAX_HIGH_FROM,
  DONATIONS_TAX_HIGH_RATE,
  DONATIONS_TAX_PERSON_EXEMPTION,
  DONATIONS_TAX_RATE,
  ESTATE_DUTY_ABATEMENT,
  ESTATE_DUTY_HIGH_FROM,
  ESTATE_DUTY_HIGH_RATE,
  ESTATE_DUTY_RATE,
  FOREIGN_EMPLOYMENT_EXEMPTION_CAP,
  FOREIGN_EMPLOYMENT_MIN_DAYS,
  FOREIGN_EMPLOYMENT_MIN_STRETCH,
  RETIREMENT_DEDUCTION_SHARE,
  RETIREMENT_LUMP_SUM_TAX_FREE,
  SBC_BRACKETS,
  SBC_BRACKETS_YEAR_ENDS,
  SBC_TURNOVER_LIMIT,
  TAX_BREAKS_CHECKED,
  TFSA_ANNUAL_CAP,
  TFSA_LIFETIME_CAP,
} from "@/lib/taxRules";
import { SMALL_ITEM_LIMIT } from "@/lib/wearAndTear";

export type TaxBreakId =
  | "turnover"
  | "equipment"
  | "small_company"
  | "inner_city"
  | "retirement"
  | "tax_free_savings"
  | "working_abroad"
  | "selling_home"
  | "gifts"
  | "estate"
  | "owe_sars";

export interface TaxBreakRow {
  id: TaxBreakId;
  icon: string;
  title: string;
  sub: string;
}

export const BUSINESS_BREAKS: TaxBreakRow[] = [
  { id: "turnover", icon: "percent", title: "Simple tax on sales", sub: "Turnover tax, for small businesses" },
  { id: "equipment", icon: "wrench.fill", title: "Write off equipment faster", sub: "Laptops, tools and machines" },
  { id: "small_company", icon: "building.2.fill", title: "Lower tax for small companies", sub: "If you run your business as a company" },
  { id: "inner_city", icon: "building.columns.fill", title: "Tax break for inner-city buildings", sub: "Buildings in an urban development zone" },
];

export const PERSONAL_BREAKS: TaxBreakRow[] = [
  { id: "retirement", icon: "chart.line.uptrend.xyaxis", title: "Retirement savings", sub: "Lowers the income you pay tax on" },
  { id: "tax_free_savings", icon: "dollarsign.circle.fill", title: "Tax-free savings", sub: "Savings with no tax on growth" },
  { id: "working_abroad", icon: "globe", title: "Working abroad", sub: "Salary earned outside South Africa" },
  { id: "selling_home", icon: "house.fill", title: "Selling your home", sub: "Profit that is tax-free" },
  { id: "gifts", icon: "gift.fill", title: "Giving money or gifts", sub: "How much you can give each year" },
  { id: "estate", icon: "doc.text.fill", title: "Tax when someone dies", sub: "Estate duty" },
  { id: "owe_sars", icon: "calendar", title: "Owe SARS money?", sub: "Paying over time" },
];

/** Business first for freelancers and sole proprietors, personal first for
 *  employees. */
export function breakGroups(role: "employee" | "employer" | "self_employed") {
  const business = { title: "For your business", rows: BUSINESS_BREAKS };
  const personal = { title: "For you personally", rows: PERSONAL_BREAKS };
  return role === "employee" ? [personal, business] : [business, personal];
}

// ── Detail content ──────────────────────────────────────────────────────────

/** "R 1 250 000" style, or "R 1.25 million" for round millions. */
export function bigRand(n: number): string {
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    const s = Number.isInteger(m) ? String(m) : m.toFixed(2).replace(/0$/, "");
    return `R ${s} million`;
  }
  return `R ${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
}
const pct = (r: number) => `${Math.round(r * 1000) / 10}%`;
/** "31 March 2030" from "2030-03-31". */
const longDate = (iso: string) => {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${months[m - 1]} ${y}`;
};

export interface TaxBreakFigure {
  label: string;
  value: string;
  sub?: string;
}

export interface TaxBreakDetail {
  title: string;
  figures: TaxBreakFigure[];
  /** Plain lines under the figures. */
  points: string[];
  source: string;
  checked: string;
  url: string;
  /** Label for the SARS link. */
  linkLabel: string;
}

/** Facts that change what a card says for this person. */
export interface TaxBreakContext {
  hasHomeOffice?: boolean;
}

const SARS = {
  turnover: "https://www.sars.gov.za/types-of-tax/turnover-tax/",
  smallBusiness: "https://www.sars.gov.za/businesses-and-employers/small-businesses-taxpayers/",
  wearAndTear: "https://www.sars.gov.za/wp-content/uploads/Legal/Notes/LAPD-IntR-IN-2012-47-Wear-And-Tear-Depreciation-Allowance.pdf",
  udzGuide: "https://www.sars.gov.za/wp-content/uploads/Ops/Guides/Legal-Pub-Guide-IT12-Guide-to-the-Urban-Development-Zone-Allowance.pdf",
  retirement: "https://www.sars.gov.za/individuals/tax-during-all-life-stages-and-events/tax-and-retirement/",
  taxFree: "https://www.sars.gov.za/types-of-tax/personal-income-tax/tax-free-investments/",
  abroad: "https://www.sars.gov.za/individuals/tax-during-all-life-stages-and-events/foreign-employment-income-exemption/",
  cgt: "https://www.sars.gov.za/tax-rates/income-tax/capital-gains-tax-cgt/",
  donations: "https://www.sars.gov.za/types-of-tax/donations-tax/",
  estate: "https://www.sars.gov.za/types-of-tax/estate-duty/",
  debt: "https://www.sars.gov.za/debt-management/",
} as const;

export const TAX_BREAK_URLS = SARS;

export function taxBreakDetail(id: Exclude<TaxBreakId, "turnover">, ctx: TaxBreakContext = {}): TaxBreakDetail {
  const checked = TAX_BREAKS_CHECKED;
  switch (id) {
    case "small_company":
      return {
        title: "Lower tax for small companies",
        figures: [
          {
            label: "No tax on the first part of profit",
            value: bigRand(SBC_BRACKETS[0].limit),
            sub: `A small business corporation pays no tax on its first ${bigRand(SBC_BRACKETS[0].limit)} of profit. This is for company years ending ${longDate(SBC_BRACKETS_YEAR_ENDS.from)} to ${longDate(SBC_BRACKETS_YEAR_ENDS.to)}.`,
          },
          {
            label: "Income limit",
            value: bigRand(SBC_TURNOVER_LIMIT),
            sub: `The company's income for the year must be ${bigRand(SBC_TURNOVER_LIMIT)} or less.`,
          },
        ],
        points: [
          "It is only for companies and close corporations, not for someone working for themselves.",
          "All shareholders must be people, and each must not own shares in most other companies.",
        ],
        source: "SARS small business tax pages",
        checked,
        url: SARS.smallBusiness,
        linkLabel: "Open the SARS page",
      };
    case "working_abroad":
      return {
        title: "Working abroad",
        figures: [
          {
            label: "Salary earned abroad that can be tax-free",
            value: bigRand(FOREIGN_EMPLOYMENT_EXEMPTION_CAP),
            sub: "A year, if you meet both day rules.",
          },
        ],
        points: [
          `More than ${FOREIGN_EMPLOYMENT_MIN_DAYS} full days outside South Africa in 12 months.`,
          `Including more than ${FOREIGN_EMPLOYMENT_MIN_STRETCH} full days in a row.`,
          "This is only for a salary from a job. Money from your own business abroad does not count.",
          "It counts for work done outside South Africa for any employer, South African or foreign.",
        ],
        source: "SARS foreign employment income page",
        checked,
        url: SARS.abroad,
        linkLabel: "Open the SARS page",
      };
    case "tax_free_savings":
      return {
        title: "Tax-free savings",
        figures: [
          { label: "You can put in each year", value: bigRand(TFSA_ANNUAL_CAP) },
          { label: "Over your lifetime", value: bigRand(TFSA_LIFETIME_CAP) },
        ],
        points: [
          "Growth in the account is not taxed: no tax on interest, dividends or gains.",
          "Putting money in does not lower the income you pay tax on.",
          "If you put in more than the limit, SARS charges 40% on the extra.",
        ],
        source: "SARS tax-free investments page",
        checked,
        url: SARS.taxFree,
        linkLabel: "Open the SARS page",
      };
    case "retirement":
      return {
        title: "Retirement savings",
        figures: [],
        points: [
          `Payments into a pension, provident fund or retirement annuity lower the income you pay tax on. You can claim up to ${pct(RETIREMENT_DEDUCTION_SHARE)} of your income, to a yearly maximum.`,
          `When you retire, the first ${bigRand(RETIREMENT_LUMP_SUM_TAX_FREE)} you take as cash is tax-free. This counts all your cash pay-outs over your lifetime.`,
        ],
        source: "SARS retirement pages and Budget 2026",
        checked,
        url: SARS.retirement,
        linkLabel: "Open the SARS page",
      };
    case "selling_home":
      return {
        title: "Selling your home",
        figures: [
          { label: "Profit on selling your home that is tax-free", value: bigRand(CGT_PRIMARY_RESIDENCE_EXCLUSION) },
          {
            label: "Other profit that is tax-free each year",
            value: bigRand(CGT_ANNUAL_EXCLUSION),
            sub: "Tax on the profit when you sell something valuable starts above this.",
          },
        ],
        points: [
          ...(ctx.hasHomeOffice
            ? ["You use part of your home as an office, so that part may not be tax-free when you sell. Speak to a registered tax practitioner before you sell."]
            : []),
          "Keep proof of what you paid and what you spent improving the home.",
        ],
        source: "SARS capital gains tax page",
        checked,
        url: SARS.cgt,
        linkLabel: "Open the SARS page",
      };
    case "gifts":
      return {
        title: "Giving money or gifts",
        figures: [
          {
            label: "You can give away each year without tax",
            value: bigRand(DONATIONS_TAX_PERSON_EXEMPTION),
            sub: "Gifts between spouses are not taxed.",
          },
          {
            label: "Tax on gifts above that",
            value: pct(DONATIONS_TAX_RATE),
            sub: `${pct(DONATIONS_TAX_HIGH_RATE)} on the part above ${bigRand(DONATIONS_TAX_HIGH_FROM)}.`,
          },
        ],
        points: ["If you owe donations tax, pay it by the end of the month after the month you gave the gift."],
        source: "SARS donations tax page",
        checked,
        url: SARS.donations,
        linkLabel: "Open the SARS page",
      };
    case "estate":
      return {
        title: "Tax when someone dies",
        figures: [
          {
            label: "The first part of an estate that is not taxed",
            value: bigRand(ESTATE_DUTY_ABATEMENT),
            sub: "Any part not used can pass to a surviving spouse.",
          },
          {
            label: "Tax on the rest",
            value: pct(ESTATE_DUTY_RATE),
            sub: `${pct(ESTATE_DUTY_HIGH_RATE)} on the part above ${bigRand(ESTATE_DUTY_HIGH_FROM)}.`,
          },
        ],
        points: ["Keep a will and your records up to date.", "Speak to a registered tax practitioner."],
        source: "SARS estate duty page",
        checked,
        url: SARS.estate,
        linkLabel: "Open the SARS page",
      };
    case "owe_sars":
      return {
        title: "Owe SARS money?",
        figures: [],
        points: [
          "If you cannot pay, you can ask SARS to let you pay over time.",
          "In some cases SARS may accept less than the full amount. SARS decides each case.",
          "A registered tax practitioner can apply for you.",
        ],
        source: "SARS debt management page",
        checked,
        url: SARS.debt,
        linkLabel: "Open the SARS page",
      };
    case "equipment":
      return {
        title: "Write off equipment faster",
        figures: [
          { label: "Items under this amount are written off in full", value: bigRand(SMALL_ITEM_LIMIT), sub: "In the year you start using them." },
        ],
        points: [
          "Other equipment is written off over its useful life, a part each year.",
          "New machinery used to make goods can be written off faster.",
        ],
        source: "SARS wear and tear guide (Interpretation Note 47)",
        checked,
        url: SARS.wearAndTear,
        linkLabel: "Open the SARS page",
      };
    case "inner_city":
      return {
        title: "Tax break for inner-city buildings",
        figures: [],
        points: [
          "If you buy or improve a building in an approved inner-city zone, you can write off part of the cost each year.",
          `The building must be in use by ${longDate(UDZ_IN_USE_BY)}.`,
          "Check your municipality's zone map to see if your building is inside a zone.",
        ],
        source: "SARS urban development zone guide",
        checked,
        url: SARS.udzGuide,
        linkLabel: "Open the SARS guide",
      };
  }
}
