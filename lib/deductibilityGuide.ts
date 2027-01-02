// ─── Deductibility guide content per role (Phase 2) ───────────────────────────
// Each group only sees what applies to it:
//   * employees: the few things SARS lets employees claim (travel with an
//     allowance or commission, a qualifying home office, retirement, medical
//     aid credits, donations, working abroad), plus side income costs when
//     "I also earn on the side" is on;
//   * employers (company owners): running a business with staff;
//   * self-employed: the live guide (app/deductibility-guide.tsx), unchanged.
// Amounts come from lib/taxRules.ts for the tax year shown, never typed here.
// Plain language, no section numbers (feedback: plain-language copy).
// ─────────────────────────────────────────────────────────────────────────────

import {
  DONATIONS_DEDUCTION_SHARE,
  FOREIGN_EMPLOYMENT_EXEMPTION_CAP,
  FOREIGN_EMPLOYMENT_MIN_DAYS,
  FOREIGN_EMPLOYMENT_MIN_STRETCH,
  taxDataForYear,
} from "@/lib/taxRules";

export interface RoleGuideEntry {
  icon: string;
  category: string;
  /** One line under the title. */
  sub: string;
  /** Badge: "0%" marks something that can't be claimed. */
  deductPct: string;
  condition: string;
  docs: string;
}

const rand = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;

export function employeeGuide(taxYear: string, hasSideIncome: boolean): RoleGuideEntry[] {
  const y = taxDataForYear(taxYear);
  const m = y.medicalCredit;
  const entries: RoleGuideEntry[] = [
    {
      icon: "car.fill",
      category: "Travel",
      sub: "With a travel allowance or mostly commission",
      deductPct: "Work share",
      condition:
        "Only if your IRP5 shows a travel allowance (code 3701 or 3702), or more than half your pay is commission. " +
        "You claim the work share of your real car costs, from your logbook, plus wear and tear on the car. " +
        "If you get an allowance, the claim can't be more than it. Driving between home and work doesn't count.",
      docs: "Logbook with every work trip and your odometer at the start and end of the tax year, plus fuel, insurance, service and licence receipts",
    },
    {
      icon: "house.fill",
      category: "Home office",
      sub: "Only if you pass all three tests",
      deductPct: "Floor ratio",
      condition:
        "You must do more than half your work from home (if most of your pay is commission: more than half away from your employer's office), " +
        "the room must be set up for work and used for nothing else, and your employer must agree to you working from home. " +
        "Then you claim the room's share of rent, rates, electricity, cleaning and repairs.",
      docs: "Floor plan or room measurements, rent or rates bills, electricity bills, a letter from your employer",
    },
    {
      icon: "building.columns.fill",
      category: "Retirement fund contributions",
      sub: "Pension, provident and retirement annuity",
      deductPct: "Up to 27.5%",
      condition:
        "What you pay into a pension, provident or retirement annuity fund, including what your employer takes off your salary (code 4001 on your IRP5). " +
        `You can deduct up to 27.5% of your income, to a maximum of ${rand(y.raDeductionAnnualCap)} for ${taxYear}.`,
      docs: "IRP5, retirement annuity tax certificate",
    },
    {
      icon: "cross.case.fill",
      category: "Medical aid",
      sub: "A credit off your tax, not a deduction",
      deductPct: "Tax credit",
      condition:
        `Your medical aid payments give you a monthly credit off your tax for ${taxYear}: ${rand(m.taxpayerOrSoleDependant)} for you, ` +
        `${rand(m.taxpayerPlusOneDependant)} for you and one family member, and ${rand(m.additionalDependant)} for each extra family member. ` +
        "Medical costs your scheme didn't pay may lower your tax further.",
      docs: "Medical aid tax certificate, receipts for costs your scheme didn't pay",
    },
    {
      icon: "dollarsign.circle.fill",
      category: "Donations",
      sub: "To approved charities",
      deductPct: `Up to ${Math.round(DONATIONS_DEDUCTION_SHARE * 100)}%`,
      condition:
        `Gifts to charities that give you an 18A receipt. You can deduct up to ${Math.round(DONATIONS_DEDUCTION_SHARE * 100)}% of your taxable income.`,
      docs: "18A receipt from the charity",
    },
    {
      icon: "globe",
      category: "Working abroad",
      sub: "Pay for work done outside South Africa",
      deductPct: "May be tax-free",
      condition:
        `Up to ${rand(FOREIGN_EMPLOYMENT_EXEMPTION_CAP)} can be tax-free if you were outside South Africa for more than ${FOREIGN_EMPLOYMENT_MIN_DAYS} full days ` +
        `in any 12 months, with more than ${FOREIGN_EMPLOYMENT_MIN_STRETCH} of them in a row.`,
      docs: "Passport stamps or travel records, payslips for the time abroad",
    },
  ];
  if (hasSideIncome) {
    entries.push({
      icon: "briefcase.fill",
      category: "Side income costs",
      sub: "Money you earn outside your job",
      deductPct: "100%",
      condition:
        "Costs of earning your side income, like freelance work, come off that income. Add them as expenses. They can't be used to lower the tax on your salary.",
      docs: "Invoices and receipts for each cost",
    });
  }
  entries.push(
    {
      icon: "arrow.left.arrow.right",
      category: "Travel your employer paid back",
      sub: "Code 3703 on your IRP5",
      deductPct: "0%",
      condition: "Money your employer paid back for work trips at the SARS rate isn't taxed, so you can't claim those km again.",
      docs: "N/A",
    },
    {
      icon: "phone.fill",
      category: "Everyday work costs",
      sub: "Phone, data, uniform, training, tools",
      deductPct: "0%",
      condition:
        "As an employee you can't claim costs like your phone, data, uniform, training, subscriptions or meals, even if they're for work. " +
        "Ask your employer to pay them back instead.",
      docs: "N/A",
    },
    {
      icon: "building.columns.fill",
      category: "Home bond interest",
      sub: "Even with a home office",
      deductPct: "0%",
      condition: "SARS doesn't allow interest on a home bond, even if you work from home. Claim your office's share of rates, electricity and repairs instead.",
      docs: "N/A",
    },
    {
      icon: "person.fill",
      category: "Personal costs",
      sub: "Anything not for your work",
      deductPct: "0%",
      condition: "Personal costs can't be claimed.",
      docs: "N/A",
    },
  );
  return entries;
}

export function employerGuide(): RoleGuideEntry[] {
  return [
    {
      icon: "person.badge.fill",
      category: "Salaries and wages",
      sub: "What you pay your staff",
      deductPct: "100%",
      condition: "Salaries, wages and bonuses paid to your staff, including directors who work in the business.",
      docs: "Payslips, payroll records and your monthly EMP201 returns",
    },
    {
      icon: "doc.text.fill",
      category: "UIF and skills levy",
      sub: "Your share as the employer",
      deductPct: "100%",
      condition: "The employer's share of UIF and the Skills Development Levy you pay each month.",
      docs: "EMP201 returns and proof of payment",
    },
    {
      icon: "cross.case.fill",
      category: "Staff benefits",
      sub: "Pension, provident and medical aid",
      deductPct: "100%",
      condition: "What the business pays into staff pension, provident and medical aid funds. These also show on each employee's IRP5.",
      docs: "Fund statements and payroll records",
    },
    {
      icon: "car.fill",
      category: "Staff travel paid back",
      sub: "Work trips in their own cars",
      deductPct: "100%",
      condition: "Money you pay back to staff for work trips in their own cars. Keep their trip records with each claim.",
      docs: "Staff logbooks or trip records, and the approved claims",
    },
    {
      icon: "car.fill",
      category: "Company vehicles",
      sub: "Cars and bakkies the business owns",
      deductPct: "Wear & tear",
      condition:
        "Running costs of company vehicles, plus wear and tear on what they cost. If staff use a company car for private trips, that's a taxable benefit on their IRP5.",
      docs: "Purchase or lease agreement, fuel, insurance and service invoices, logbooks",
    },
    {
      icon: "building.2.fill",
      category: "Premises",
      sub: "Rent, rates, electricity, repairs",
      deductPct: "100%",
      condition: "The cost of the offices, shop or workshop the business uses.",
      docs: "Lease, municipal bills, repair invoices",
    },
    {
      icon: "wrench.fill",
      category: "Equipment and tools",
      sub: "Spread over the item's life",
      deductPct: "Wear & tear",
      condition: "Computers, machinery, furniture and tools the business owns. Claimed as wear and tear over the item's life.",
      docs: "Purchase invoice, asset register",
    },
    {
      icon: "laptopcomputer",
      category: "Software and subscriptions",
      sub: "Used to run the business",
      deductPct: "100%",
      condition: "Software, online services and subscriptions the business uses.",
      docs: "Invoices or statements",
    },
    {
      icon: "fork.knife",
      category: "Meals and entertainment",
      sub: "With clients or for staff",
      deductPct: "100%",
      condition: "Business meals and entertainment. Note who was there and why. You can't claim back the VAT.",
      docs: "Receipt with who was there and why",
    },
    {
      icon: "doc.text.fill",
      category: "Professional fees",
      sub: "Accountant, lawyer, consultants",
      deductPct: "100%",
      condition: "Fees for running the business. Legal fees for buying property, vehicles or another business can't be claimed.",
      docs: "Tax invoice from the practitioner",
    },
    {
      icon: "megaphone.fill",
      category: "Marketing",
      sub: "Adverts and promotion",
      deductPct: "100%",
      condition: "Costs of promoting the business.",
      docs: "Invoices",
    },
    {
      icon: "creditcard.fill",
      category: "Bank charges",
      sub: "Business accounts only",
      deductPct: "100%",
      condition: "Fees on the business's own bank accounts.",
      docs: "Bank statements",
    },
    {
      icon: "person.fill",
      category: "Owners' personal costs",
      sub: "Paid by the business",
      deductPct: "0%",
      condition:
        "Personal costs of the owners or directors aren't business costs. If the business pays them, they count as salary or a dividend.",
      docs: "N/A",
    },
    {
      icon: "exclamationmark.triangle.fill",
      category: "Fines and penalties",
      sub: "Including SARS penalties",
      deductPct: "0%",
      condition: "Traffic fines, SARS penalties and interest on late tax can't be claimed.",
      docs: "N/A",
    },
  ];
}
