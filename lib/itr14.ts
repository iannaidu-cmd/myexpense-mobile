// ─── ITR14 worksheet (Phase 2, part 5: C8 and download L3) ────────────────────
// The company's figures in the order of the ITR14 on eFiling, with SARS's own
// field names, so the owner or their accountant can type them in. It does
// not send anything to SARS.
//
// Source: SARS IT-GEN-04-G01 "How to complete the income tax return (ITR14)
// for companies", revision 20, effective 7 Dec 2026 (checked 30 Dec 2026):
// - Form type (section 3): Micro Business when qualifying turnover is
//   R1 million or less and total assets R5 million or less; Small Business
//   when gross income is R20 million or less and total assets R10 million
//   or less; otherwise Medium to Large. The form is picked from the sales,
//   then moved up if the year-end balances the owner typed (lib/balanceSheet.ts)
//   have more assets than the form allows.
// - Income Statement and Tax Computation labels: Annexure C (13.2.13–14,
//   Micro) and Annexure D (14.2.21–27, Small), word for word.
// - Small Business Corporation questions: 14.2.12.
// - Whole rands, no cents. Fields MyExpense can't know (stock counts,
//   depreciation in the financial statements) are left for the owner's
//   records, never filled with a guess. The balance sheet holds what the
//   owner typed from the financial statements, plus the owners' loans.
//
// The figures are the same sums as company Home and Reports
// (lib/companyFigures.ts): deductible amounts without claimable VAT, and
// the asset register's allowances (lib/assets.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { LOW_VALUE_LIMIT, assetYear, methodShort, type AllowanceMethod, type AssetInput } from "@/lib/assets";
import { companyDeductible, companyTaxFor } from "@/lib/companyFigures";
import { sbcResult, type SbcAnswers } from "@/lib/companyTax";
import { inCompanyYear, type CompanyYear } from "@/lib/companyYear";
import { loanBalanceLines, type LoanBalanceLine, type LoanEntry, type OwnerLoan } from "@/lib/ownerLoans";
import { MICRO_ASSET_LIMIT, SMALL_ASSET_LIMIT, assetTestForm, balanceSheetFor, type BalanceSheet, type SavedBalanceSheet } from "@/lib/balanceSheet";
import { incomeExVat } from "@/lib/vat";
import { companyCapitalGainsNote, disposalKindShort, type CapitalGainYear } from "@/lib/capitalGains";
/** Company sales with the turnover tax split (services/capitalGainService.ts). */
type GainsWithTurnover = CapitalGainYear & { turnoverCapital?: number; financialGain?: number };

export const ITR14_GUIDE_SOURCE = "SARS guide IT-GEN-04-G01, revision 20";
export const ITR14_GUIDE_CHECKED = "30 Dec 2026";
export const ITR14_GUIDE_URL =
  "https://www.sars.gov.za/it-gen-04-g01-how-to-complete-the-income-tax-return-itr14-for-companies-external-guide/";

/** Section 3 of the guide. */
export const MICRO_TURNOVER_LIMIT = 1_000_000;
export const SMALL_GROSS_INCOME_LIMIT = 20_000_000;

export type Itr14Form = "micro" | "small" | "medium_large";

export const FORM_NAME: Record<Itr14Form, string> = {
  micro: "Micro Business",
  small: "Small Business",
  medium_large: "Medium to Large Business",
};

/** The asset test SARS also applies, which MyExpense can't check. */
export const FORM_ASSET_NOTE: Record<Itr14Form, string> = {
  micro: "SARS uses this form when sales are R1 million or less and the company's total assets are R5 million or less. If total assets are higher, it is the Small Business form.",
  small: "SARS uses this form when income is R20 million or less and the company's total assets are R10 million or less. If total assets are higher, it is the Medium to Large Business form.",
  medium_large: "Income is over R20 million, so SARS uses the Medium to Large Business form. It asks for more than this worksheet covers: work with your accountant.",
};

export function itr14FormFor(sales: number, grossIncome: number): Itr14Form {
  if (sales <= MICRO_TURNOVER_LIMIT) return "micro";
  if (grossIncome <= SMALL_GROSS_INCOME_LIMIT) return "small";
  return "medium_large";
}

// ── Field names (verbatim from the guide) ───────────────────────────────────
const F = {
  sales: "Sales (Turnover).",
  closingStock: "Plus: Closing stock.",
  purchases: "Less: Purchases.",
  openingStock: "Less: Opening stock.",
  costOfSales: "Less: Cost of sales",
  // Income items
  interest: "Interest (excluding SARS interest (s7E)).",
  rentalsIncome: "Admin, Management, secretarial, rentals.",
  otherIncome: "Other income.",
  // Expense items, Small Business (14.2.21 f)
  sAdmin: "Admin, Management, secretarial fees, rentals.",
  sBadDebts: "Bad debts written off.",
  sProfessional: "Consulting, legal, and professional fees.",
  sDepreciation: "Depreciation.",
  sInterest: "Interest paid.",
  sRepairs: "Repairs and maintenance.",
  sSalaries: "Salaries and Wages (incl. Medical, Pension and Provident Fund Contributions).",
  sTravel: "Travelling expenses.",
  sOther: "Other expenses (excluding expenses listed above).",
  // Expense items, Micro Business (13.2.13 h)
  mBadDebts: "Bad debts written off.",
  mDepreciation: "Depreciation.",
  mInterest: "Interest Paid",
  mMunicipal: "Municipal charges (electricity, water, sewerage, refuse, rates & taxes)",
  mSalaries: "Salaries and wages (incl. directors’/members’ remuneration).",
  mRepairs: "Repairs, maintenance, insurance, alterations and improvements.",
  mTravel: "Travelling expenses.",
  mOther: "Other expenses (excluding expenses listed above).",
} as const;

/** Which ITR14 expense item each company category goes to. Anything not
 *  listed goes to "Other expenses", broken down on the schedule. Trading
 *  stock goes to purchases / cost of sales instead. */
const SMALL_EXPENSE_ITEM: Record<string, string> = {
  Rent: F.sAdmin,
  "Bad debts": F.sBadDebts,
  "Professional Fees": F.sProfessional,
  "Interest & Finance Charges": F.sInterest,
  "Repairs & Maintenance": F.sRepairs,
  "Salaries and wages": F.sSalaries,
  "Travel & Transport": F.sTravel,
};
const MICRO_EXPENSE_ITEM: Record<string, string> = {
  "Bad debts": F.mBadDebts,
  "Interest & Finance Charges": F.mInterest,
  Utilities: F.mMunicipal,
  "Salaries and wages": F.mSalaries,
  "Repairs & Maintenance": F.mRepairs,
  Insurance: F.mRepairs,
  "Travel & Transport": F.mTravel,
};
const SMALL_EXPENSE_ORDER = [F.sAdmin, F.sBadDebts, F.sProfessional, F.sDepreciation, F.sInterest, F.sRepairs, F.sSalaries, F.sTravel, F.sOther];
const MICRO_EXPENSE_ORDER = [F.mBadDebts, F.mDepreciation, F.mInterest, F.mMunicipal, F.mSalaries, F.mRepairs, F.mTravel, F.mOther];
const STOCK_CATEGORY = "Trading stock and materials";
const EQUIPMENT_CATEGORY = "Equipment & Tools";

/** Special allowance line for each write-off rule (14.2.23 Small, 13.2.14 f Micro). */
function allowanceLine(method: AllowanceMethod, form: Itr14Form): string {
  if (form === "micro") {
    if (method === "full" || method === "wear_and_tear") return "Wear and tear: s11(e).";
    if (method === "s12e_50_30_20") return "Plant and machinery where company qualifies as an SBC (Small Business Corporation): s12E";
    return "Other Adjustments: Allowable (only include items not listed above).";
  }
  switch (method) {
    case "full":
    case "wear_and_tear":
      return "Wear and tear allowance (s11(e))";
    case "s12e_50_30_20":
      return "Plant and machinery where company qualifies as an SBC (s12E)";
    case "s12b_50_30_20":
      return "Machinery, plant, implements, utensils and articles deduction (s12B) - excluding solar energy";
    case "s12c_new":
    case "s12c_used":
      return "Manufacturers, hotel keepers, aircraft, ship, storage and packing of agricultural products deduction (s12C)";
    case "s13quin":
      return "Commercial building deduction (s13quin)";
    case "s12s":
      return "Deductions in respect of buildings in special economic zones (s12S)";
    case "s13quat":
      return "UDZ (s13quat) - erection of a new building and /or extensions or additions to any existing buildings (excl. low - cost residential units).";
    case "s13quat_improvement":
      return "UDZ (s13quat) - improvements to existing buildings (excl. low-cost residential units).";
    case "s13quat_lowcost_new":
      return "UDZ (s13quat) - erection of a new building and /or extensions or additions to any existing buildings (low-cost residential units)";
    case "s13quat_lowcost_improvement":
      return "UDZ (s13quat) - improvements to existing buildings (low-cost residential units)";
  }
}

const LOSS_ON_SALE_LINE: Record<Itr14Form, string> = {
  micro: "Depreciable Asset Allowance: s 11(o).",
  small: "Depreciable asset allowance (s11(o))",
  medium_large: "Depreciable asset allowance (s11(o))",
};

/** Recoupment lines change with the year of assessment (14.2.27, 13.2.14 e). */
function recoupmentLine(form: Itr14Form, yearOfAssessment: number, wearAndTear: boolean): string {
  if (form === "micro") {
    return yearOfAssessment >= 2024 && yearOfAssessment <= 2026
      ? "Taxable amounts not declared in Income Statement (incl. recoupments, excl. recoupment in terms of s8(4)(nA) for Enhanced Renewable Energy assets as contemplated in s12BA)"
      : "Taxable amounts not declared in Income Statement (incl. recoupments)";
  }
  if (yearOfAssessment >= 2027) return "Recoupments";
  return wearAndTear
    ? "Wear and tear (s8(4))"
    : yearOfAssessment >= 2024
      ? "Recoupments (excl. wear and tear) (s8(4)) and Recoupment in terms of s8(4)(nA) for Enhanced Renewable Energy assets as contemplated in s12BA)"
      : "Recoupment (excluding wear and tear) (s8(4))";
}

export const TAXABLE_INCOME_LINE =
  "Amounts to be Included in the Determination of Taxable Income before the deduction of s7F SARS interest repaid, s18A donations and s6quat(1C) foreign tax credit (Excluding assessed losses brought forward and capital gains/losses).";
export const DEPRECIATION_ADD_BACK = "Depreciation according to financial statements";
export const DEPRECIATION_ADD_BACK_MICRO = "Depreciation according to financial statements.";

// ── Inputs ──────────────────────────────────────────────────────────────────
export type Itr14Income = { date: string; amount: number | string; vat_amount?: number | string | null; source?: string | null };
export type Itr14Expense = {
  id: string;
  expense_date: string;
  amount: number | string;
  vat_amount?: number | string | null;
  business_use_pct?: number | string | null;
  category: string;
  is_deductible: boolean;
  receipt_url?: string | null;
  vendor?: string | null;
};
export type Itr14Asset = AssetInput & { id: string; name: string };

export type Itr14Company = SbcAnswers & {
  name: string;
  registration_number: string | null;
  income_tax_number: string | null;
  year_end_month: number;
  vat_number: string | null;
  assessed_loss: number | null;
  turnover_tax_registered: boolean;
  turnover_tax_answers?: { personal_service_provider?: boolean | null } | null;
};

// ── Output ──────────────────────────────────────────────────────────────────
/** A worksheet value: whole rands, a Y/N answer, text, or left for the owner. */
export type Itr14Value = { kind: "rands"; value: number } | { kind: "text"; value: string } | { kind: "blank"; hint: string };
export interface Itr14Line {
  label: string;
  value: Itr14Value;
  /** Sub-heading row inside a section, no value. */
  heading?: boolean;
  /** Bold total row. */
  total?: boolean;
}
export interface Itr14Section {
  title: string;
  note?: string;
  lines: Itr14Line[];
}
export interface Itr14AssetRow {
  id: string;
  name: string;
  inUseOn: string;
  rule: string;
  cost: number;
  thisYear: number;
}
export interface Itr14Missing {
  kind: "no_slip" | "big_equipment" | "sbc_questions" | "tax_number" | "reg_number";
  title: string;
  sub: string;
  /** Expense id for slip and equipment items. */
  id?: string;
}
export interface Itr14Worksheet {
  form: Itr14Form;
  /** Year-end loans between the company and its owners (extra 3). */
  balanceSheet: LoanBalanceLine[];
  /** The ITR14 balance sheet (Micro and Small forms): typed figures and loans. */
  balance: BalanceSheet | null;
  /** The same, as worksheet lines for the PDF and CSV. */
  balanceSection: Itr14Section | null;
  /** Why this form: the sales test, and the asset test when balances are typed. */
  formNote: string;
  /** Things the company sold this year (80% of the net gain is taxed), or null. */
  capitalGains: Itr14Section | null;
  yearOfAssessment: number;
  yearEndIso: string;
  particulars: Itr14Line[];
  /** Small Business Corporation block (Small Business form only). */
  sbc: Itr14Section | null;
  incomeStatement: Itr14Section[];
  taxComputation: Itr14Section;
  assets: Itr14AssetRow[];
  otherExpenses: { label: string; amount: number }[];
  missing: Itr14Missing[];
  /** Same figures the screen shows. */
  totals: {
    sales: number;
    otherIncome: number;
    expenses: number;
    netProfit: number;
    allowances: number;
    taxableBeforeLoss: number;
    assetCost: number;
    assetCount: number;
    /** 80% of the net gain on things sold (0 when none). */
    capitalGain: number;
  };
  estimate: { tax: number; basis: string; taxableIncome: number };
}

const rands = (n: number) => Math.round(n);
const R = (n: number): Itr14Value => ({ kind: "rands", value: rands(n) });
const T = (s: string): Itr14Value => ({ kind: "text", value: s });
const B = (hint: string): Itr14Value => ({ kind: "blank", hint });
const yn = (v: boolean | null | undefined, hint: string): Itr14Value => (v == null ? B(hint) : T(v ? "Y" : "N"));

const isInterest = (s: string | null | undefined) => /Interest Received/i.test(s ?? "");
const isRental = (s: string | null | undefined) => /Rental Income/i.test(s ?? "");
const isOtherIncome = (s: string | null | undefined) => (s ?? "").trim().toLowerCase() === "other";

export function buildItr14(
  company: Itr14Company,
  year: CompanyYear,
  incomeRows: Itr14Income[],
  expenseRows: Itr14Expense[],
  assetRows: Itr14Asset[],
  ownerLoans?: { loans: OwnerLoan[]; entries: Record<string, LoanEntry[]> },
  savedBalance?: SavedBalanceSheet | null,
  gains?: GainsWithTurnover | null,
): Itr14Worksheet {
  const vat = !!company.vat_number;
  const inc = incomeRows.filter((i) => inCompanyYear(i.date, year));
  const exp = expenseRows.filter((e) => inCompanyYear(e.expense_date, year));

  // ── Income ────────────────────────────────────────────────────────────────
  let sales = 0;
  let interest = 0;
  let rentals = 0;
  let other = 0;
  for (const i of inc) {
    const a = incomeExVat(i);
    if (isInterest(i.source)) interest += a;
    else if (isRental(i.source)) rentals += a;
    else if (isOtherIncome(i.source)) other += a;
    else sales += a;
  }
  const grossIncome = sales + interest + rentals + other;
  const salesForm = itr14FormFor(sales, grossIncome);
  // The balance sheet: loans from MyExpense, the rest as typed. Its total
  // assets can move the company up a form (section 3).
  const loanLinesFor = (f: Itr14Form) => (ownerLoans ? loanBalanceLines(f, ownerLoans.loans, ownerLoans.entries, year.endIso) : []);
  let assetTaxValue: number | null = null;
  for (const a of assetRows) {
    const y = assetYear(a, company.year_end_month, year);
    if (y.yearOfUse < 1 || y.sold) continue;
    assetTaxValue = (assetTaxValue ?? 0) + Math.max(y.taxValueAtStart - y.allowance, 0);
  }
  const typedAssets =
    savedBalance && salesForm !== "medium_large"
      ? balanceSheetFor(salesForm, savedBalance, loanLinesFor(salesForm), assetTaxValue).totalAssets
      : null;
  const form = assetTestForm(salesForm, typedAssets);
  const balance = form === "medium_large" ? null : balanceSheetFor(form, savedBalance ?? null, loanLinesFor(form), assetTaxValue);
  const formNote =
    typedAssets == null
      ? FORM_ASSET_NOTE[form]
      : form !== salesForm
        ? `Your year-end balances show total assets of R${rands(typedAssets).toLocaleString("en-ZA")}, over the R${(salesForm === "micro" ? MICRO_ASSET_LIMIT : SMALL_ASSET_LIMIT).toLocaleString("en-ZA")} limit, so SARS uses the ${FORM_NAME[form]} form.${form === "medium_large" ? " It asks for more than this worksheet covers: work with your accountant." : " Type the balances again in its fields."}`
        : `Your year-end balances show total assets of R${rands(typedAssets).toLocaleString("en-ZA")}, within the R${(form === "micro" ? MICRO_ASSET_LIMIT : SMALL_ASSET_LIMIT).toLocaleString("en-ZA")} limit for this form.`;
  const micro = form === "micro";

  // ── Expenses, by ITR14 item ───────────────────────────────────────────────
  const map = micro ? MICRO_EXPENSE_ITEM : SMALL_EXPENSE_ITEM;
  const otherItem = micro ? F.mOther : F.sOther;
  const byItem: Record<string, number> = {};
  const otherByCategory: Record<string, number> = {};
  let purchases = 0;
  for (const e of exp) {
    const d = companyDeductible(e, vat);
    if (d <= 0) continue;
    if (e.category === STOCK_CATEGORY) {
      purchases += d;
      continue;
    }
    const item = map[e.category] ?? otherItem;
    byItem[item] = (byItem[item] ?? 0) + d;
    if (item === otherItem) otherByCategory[e.category] = (otherByCategory[e.category] ?? 0) + d;
  }
  const expenseItemsTotal = Object.values(byItem).reduce((s, v) => s + v, 0);
  const expenses = expenseItemsTotal + purchases;
  // Before depreciation: the financial statements' depreciation goes in and
  // is added back again, so it doesn't change the taxable amount.
  const netProfit = grossIncome - expenses;

  // ── Assets ────────────────────────────────────────────────────────────────
  const assets: Itr14AssetRow[] = [];
  const allowanceByLine: Record<string, number> = {};
  const recoupByLine: Record<string, number> = {};
  let allowances = 0;
  let recoupments = 0;
  let lossOnSale = 0;
  let assetCost = 0;
  let assetCount = 0;
  for (const a of assetRows) {
    const y = assetYear(a, company.year_end_month, year);
    if (y.yearOfUse < 1) continue; // not in use yet this year
    if (y.sold && y.allowance === 0 && y.recoupment === 0 && y.lossOnSale === 0) continue; // sold in an earlier year
    assetCount += 1;
    assetCost += a.cost;
    if (y.allowance > 0) {
      const line = allowanceLine(a.method, form);
      allowanceByLine[line] = (allowanceByLine[line] ?? 0) + y.allowance;
      allowances += y.allowance;
    }
    if (y.recoupment > 0) {
      const line = recoupmentLine(form, year.endYear, a.method === "wear_and_tear" || a.method === "full");
      recoupByLine[line] = (recoupByLine[line] ?? 0) + y.recoupment;
      recoupments += y.recoupment;
    }
    lossOnSale += y.lossOnSale;
    assets.push({
      id: a.id,
      name: a.name,
      inUseOn: a.in_use_on.slice(0, 10).replace(/-/g, "/"),
      rule: `${methodShort(a.method, a.useful_life_years)}, year ${y.yearOfUse}`,
      cost: a.cost,
      thisYear: y.allowance,
    });
  }
  if (lossOnSale > 0) allowanceByLine[LOSS_ON_SALE_LINE[form]] = lossOnSale;
  const assetNet = allowances + lossOnSale - recoupments;
  const taxableBeforeLoss = netProfit - assetNet;

  // ── Particulars (14.2.1) ──────────────────────────────────────────────────
  const fye = year.endIso.replace(/-/g, "");
  const particulars: Itr14Line[] = [
    { label: "Tax Reference number", value: company.income_tax_number ? T(company.income_tax_number) : B("Add it in company details") },
    { label: "Year of Assessment", value: T(String(year.endYear)) },
    { label: "Registered Name", value: T(company.name) },
    { label: "Company/CC registration number", value: company.registration_number ? T(company.registration_number) : B("Add it in company details") },
    { label: "Financial year-end (CCYYMMDD)", value: T(fye) },
  ];

  // ── Small Business Corporation (14.2.12) ──────────────────────────────────
  const sbc = sbcResult(company, grossIncome);
  const sbcSection: Itr14Section | null = micro
    ? null
    : {
        title: "Small Business Corporation",
        lines: [
          {
            label: "Is the company a Small Business Corporation as defined in s12E?",
            value: sbc.status === "may_qualify" ? T("Y") : sbc.status === "does_not_qualify" ? T("N") : B("Answer the small business questions"),
          },
          { label: "State the gross income, as defined in s1, of the company.", value: R(grossIncome) },
          {
            label:
              "Does the company declare that not more than 20% of the total of all receipts and accruals (other than of a capital nature) and all capital gains of the company consists collectively of investment income and income from rendering a personal service?",
            value: yn(
              company.investment_or_personal_services_over_20pct == null ? null : !company.investment_or_personal_services_over_20pct,
              "Answer the small business questions",
            ),
          },
          {
            label: "Does the company declare that the company is not a Personal Service Provider as defined in the Fourth Schedule?",
            value: yn(
              company.turnover_tax_answers?.personal_service_provider == null ? null : !company.turnover_tax_answers.personal_service_provider,
              "From your records",
            ),
          },
          {
            label: "Does the company declare that all of the shareholders/members were natural persons (individuals) throughout the year of assessment?",
            value: yn(company.owners_all_people, "Answer the small business questions"),
          },
          {
            label:
              "Does the company declare that none of the shareholders/members of the company held shares / interests in another close corporation, company or co-operative other than those specified in s12(E)(4)(a)(ii)?",
            value: yn(company.owners_hold_other_shares == null ? null : !company.owners_hold_other_shares, "Answer the small business questions"),
          },
        ],
      };

  // ── Income Statement ──────────────────────────────────────────────────────
  const stockHint = "From your stock count";
  const gross: Itr14Section = micro
    ? {
        title: "Income Statement: Gross Profit / Loss (R)",
        note: "Cost of sales here is what the company bought as trading stock. Adjust it for stock on hand at the start and end of the year.",
        lines: [
          { label: F.sales, value: R(sales) },
          { label: F.costOfSales, value: R(purchases) },
          { label: "Gross profit / loss", value: R(sales - purchases), total: true },
        ],
      }
    : {
        title: "Income Statement: Gross Profit / Loss (R)",
        lines: [
          { label: F.sales, value: R(sales) },
          { label: F.closingStock, value: B(stockHint) },
          { label: F.purchases, value: R(purchases) },
          { label: F.openingStock, value: B(stockHint) },
          { label: "Gross profit / loss (before stock)", value: R(sales - purchases), total: true },
        ],
      };
  const incomeItems: Itr14Line[] = [{ label: "Income Items (Only credit amounts)", value: B(""), heading: true }];
  if (!micro) incomeItems.push({ label: F.rentalsIncome, value: R(rentals) });
  incomeItems.push({ label: F.interest, value: R(interest) });
  incomeItems.push({ label: F.otherIncome, value: R(micro ? other + rentals : other) });
  const depreciationHint = "From your financial statements";
  const expenseItems: Itr14Line[] = [{ label: "Expense Items (Only debit amounts)", value: B(""), heading: true }];
  for (const label of micro ? MICRO_EXPENSE_ORDER : SMALL_EXPENSE_ORDER) {
    if (label === F.sDepreciation) expenseItems.push({ label, value: B(depreciationHint) });
    else expenseItems.push({ label, value: R(byItem[label] ?? 0) });
  }
  expenseItems.push({ label: "Net Profit / Loss (before depreciation)", value: R(netProfit), total: true });
  const statement: Itr14Section = {
    title: "Income Statement (R)",
    note: "Items not listed are 0. The breakdown of other expenses is on the last page.",
    lines: [...incomeItems, ...expenseItems],
  };

  // ── Tax Computation ───────────────────────────────────────────────────────
  const tax: Itr14Line[] = [{ label: "Net Profit / Loss (before depreciation)", value: R(netProfit) }];
  tax.push({
    label: micro ? "Adjustments: Allowable" : "Debit Adjustments (Decrease Net Profit/Increase Net Loss): Special Allowances not Claimed in the Income Statement",
    value: B(""),
    heading: true,
  });
  const allowanceLines = Object.entries(allowanceByLine);
  if (allowanceLines.length === 0) tax.push({ label: "No allowances on the company's assets this year", value: R(0) });
  for (const [label, v] of allowanceLines) tax.push({ label, value: R(v) });
  tax.push({ label: micro ? "Adjustments: Added back" : "Credit Adjustments (Increase Net Profit/Decrease Net Loss)", value: B(""), heading: true });
  tax.push({ label: micro ? DEPRECIATION_ADD_BACK_MICRO : DEPRECIATION_ADD_BACK, value: B(depreciationHint) });
  for (const [label, v] of Object.entries(recoupByLine)) tax.push({ label, value: R(v) });
  tax.push({ label: TAXABLE_INCOME_LINE, value: R(taxableBeforeLoss), total: true });

  // ── Missing records ───────────────────────────────────────────────────────
  const missing: Itr14Missing[] = [];
  if (!company.income_tax_number)
    missing.push({ kind: "tax_number", title: "Company tax number", sub: "Company details · not added yet" });
  if (!company.registration_number)
    missing.push({ kind: "reg_number", title: "Registration number", sub: "Company details · not added yet" });
  if (!micro && sbc.status === "not_answered")
    missing.push({ kind: "sbc_questions", title: "Small business questions", sub: "Small business · not answered yet" });
  for (const e of exp) {
    if (e.category === EQUIPMENT_CATEGORY && Number(e.amount) > LOW_VALUE_LIMIT)
      missing.push({ kind: "big_equipment", id: e.id, title: e.vendor || EQUIPMENT_CATEGORY, sub: "Equipment over R7 000 · add it to Things you own" });
  }
  for (const e of exp) {
    if (!e.receipt_url && e.is_deductible && e.category !== "Salaries and wages" && e.category !== "UIF and SDL")
      missing.push({ kind: "no_slip", id: e.id, title: e.vendor || e.category, sub: `${e.category} · no slip yet` });
  }

  const est = companyTaxFor(
    {
      income: grossIncome,
      deductions: expenses,
      capitalGain: gains?.taxableCapitalGain ?? 0,
      turnoverCapital: gains?.turnoverCapital ?? 0,
      financialGain: gains?.financialGain ?? 0,
    },
    company,
    assetNet,
    year.endIso,
  );
  const gainsSection: Itr14Section | null = gains && (gains.rows.length || gains.lossBroughtForward > 0)
    ? {
        title: "Capital Gains / Losses (R)",
        note: companyCapitalGainsNote(gains, (n) => `R ${rands(n).toLocaleString("en-ZA")}`),
        lines: [
          ...gains.rows.map((r) => ({
            label: `${r.disposal.description} (${disposalKindShort(r.disposal.kind)}, sold ${r.disposal.sold_on}): proceeds ${rands(r.disposal.proceeds).toLocaleString("en-ZA")}, base cost ${rands(r.disposal.base_cost + r.disposal.selling_costs).toLocaleString("en-ZA")}`,
            value: R(r.gain),
          })),
          ...(gains.lossBroughtForward > 0 ? [{ label: "Assessed capital loss from earlier years", value: R(gains.lossBroughtForward) }] : []),
          { label: "Taxable capital gain (80% of the net gain)", value: R(gains.taxableCapitalGain), total: true },
          ...(gains.lossCarriedForward > 0 ? [{ label: "Assessed capital loss carried forward", value: R(gains.lossCarriedForward) }] : []),
        ],
      }
    : null;

  return {
    form,
    balanceSheet: loanLinesFor(form),
    balance,
    balanceSection: balance ? balanceSection(balance) : null,
    formNote,
    capitalGains: gainsSection,
    yearOfAssessment: year.endYear,
    yearEndIso: year.endIso,
    particulars,
    sbc: sbcSection,
    incomeStatement: [gross, statement],
    taxComputation: {
      title: "Tax Computation (R)",
      note: "SARS applies any assessed loss from the company's last assessment and works out the tax.",
      lines: tax,
    },
    assets,
    otherExpenses: Object.entries(otherByCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([label, amount]) => ({ label, amount: rands(amount) })),
    missing,
    totals: {
      sales: rands(sales),
      otherIncome: rands(interest + rentals + other),
      expenses: rands(expenses),
      netProfit: rands(netProfit),
      allowances: rands(assetNet),
      taxableBeforeLoss: rands(taxableBeforeLoss),
      assetCost: rands(assetCost),
      assetCount,
      capitalGain: rands(gains?.taxableCapitalGain ?? 0),
    },
    estimate: { tax: rands(est.tax), basis: est.basis, taxableIncome: rands(est.taxableIncome) },
  };
}

/** The balance sheet as worksheet lines: each field under its heading, blanks
 *  for what's still to type, descriptions, and the two totals SARS works out. */
function balanceSection(b: BalanceSheet): Itr14Section {
  const lines: Itr14Line[] = [];
  let group = "";
  for (const l of b.lines) {
    if (l.field.group !== group) {
      group = l.field.group;
      lines.push({ label: group, value: B(""), heading: true });
    }
    lines.push({ label: l.field.label, value: l.value == null ? B("From your financial statements (0 if none)") : R(l.value) });
    if (l.field.needsDescription && (l.value ?? 0) > 0)
      lines.push({ label: "Description", value: l.description ? T(l.description) : B("Describe what this is, up to 150 characters") });
  }
  lines.push({ label: "Total assets", value: R(b.totalAssets), total: true });
  lines.push({ label: "Total equity and liabilities", value: R(b.totalEquityAndLiabilities), total: true });
  const notes = [
    "SARS works out both totals; they're here so you can check that they match.",
    b.difference !== 0 ? `They differ by R${Math.abs(b.difference).toLocaleString("en-ZA")}: check the figures against your financial statements.` : "",
    b.missing.length ? `${b.missing.length} field${b.missing.length === 1 ? " is" : "s are"} still empty. SARS needs every field, 0 if it doesn't apply.` : "",
    b.lines.some((l) => l.fromLoans) ? "The long-term loan fields include the loans between the company and its owners from your records." : "",
  ].filter(Boolean);
  return { title: "Balance Sheet (R)", note: notes.join(" "), lines };
}

// ── CSV (same labels and order as the PDF) ──────────────────────────────────
const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const csvValue = (v: Itr14Value) => (v.kind === "rands" ? String(v.value) : v.kind === "text" ? v.value : "");

export function itr14Csv(w: Itr14Worksheet, generatedOn: string): string {
  const rows: string[][] = [["Section", "Field", "Value"]];
  const add = (section: string, lines: Itr14Line[]) => {
    for (const l of lines) if (!l.heading) rows.push([section, l.label, csvValue(l.value)]);
  };
  add("Company/Close Corporation Particulars", w.particulars);
  rows.push(["Company/Close Corporation Particulars", "ITR14 form type", FORM_NAME[w.form]]);
  rows.push(["Company/Close Corporation Particulars", "Why this form", w.formNote]);
  if (w.sbc) add(w.sbc.title, w.sbc.lines);
  if (w.balanceSection) add(w.balanceSection.title, w.balanceSection.lines);
  else for (const l of w.balanceSheet) rows.push([`Balance Sheet: ${l.side === "asset" ? "assets" : "liabilities"}`, l.label, String(l.rands)]);
  for (const s of w.incomeStatement) add(s.title, s.lines);
  add(w.taxComputation.title, w.taxComputation.lines);
  if (w.capitalGains) add(w.capitalGains.title, w.capitalGains.lines);
  for (const a of w.assets) rows.push(["Schedule: assets behind the allowances", `${a.name} (${a.inUseOn}, ${a.rule}, cost ${rands(a.cost)})`, String(rands(a.thisYear))]);
  for (const o of w.otherExpenses) rows.push(["Schedule: other expenses", o.label, String(o.amount)]);
  rows.push(["Not on the ITR14: MyExpense estimate", w.estimate.basis, String(w.estimate.tax)]);
  rows.push(["", `Prepared with MyExpense from your records on ${generatedOn}. Not issued by SARS.`, ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

// ── PDF (L3): three pages, like the prototype ───────────────────────────────
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => Math.round(n).toLocaleString("en-ZA").replace(/,/g, " ");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function itr14HTML(
  w: Itr14Worksheet,
  company: Pick<Itr14Company, "name" | "income_tax_number" | "turnover_tax_registered">,
  generatedOn: string,
  c: { text: string; textSub: string; border: string },
  tt03Note?: string,
): string {
  const [y, m, d] = w.yearEndIso.split("-").map(Number);
  const yearEnd = `${d} ${MONTHS[m - 1]} ${y}`;
  const cell = (v: Itr14Value) =>
    v.kind === "rands"
      ? `<td class="v">${money(v.value)}</td>`
      : v.kind === "text"
        ? `<td class="v">${esc(v.value)}</td>`
        : `<td class="v blank">${esc(v.hint)}</td>`;
  const table = (lines: Itr14Line[]) =>
    `<table>${lines
      .map((l) =>
        l.heading
          ? `<tr><td colspan="2" class="h">${esc(l.label)}</td></tr>`
          : `<tr${l.total ? ' class="t"' : ""}><td>${esc(l.label)}</td>${cell(l.value)}</tr>`,
      )
      .join("")}</table>`;
  const section = (s: Itr14Section) => `<h2>${esc(s.title)}</h2>${table(s.lines)}${s.note ? `<p class="sub">${esc(s.note)}</p>` : ""}`;
  const foot = (n: number) =>
    `<p class="foot">${esc(company.name)}${company.income_tax_number ? ` · ${esc(company.income_tax_number)}` : ""} · Prepared with MyExpense from your records on ${esc(generatedOn)}. Not issued by SARS. Page ${n} of 3</p>`;
  const head = (sub: string) => `<h1>ITR14 Worksheet</h1><p class="sub">${esc(sub)}</p><p class="sub">Year ending ${esc(yearEnd)}</p>`;
  const intro = `Company figures in the order of the ITR14 (${FORM_NAME[w.form]}) on eFiling, with SARS's field names.`;

  const assetTable = w.assets.length
    ? `<table class="list"><tr><th>Asset</th><th>First used</th><th>Allowance</th><th class="v">Cost (R)</th><th class="v">This year (R)</th></tr>${w.assets
        .map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.inUseOn)}</td><td>${esc(a.rule)}</td><td class="v">${money(a.cost)}</td><td class="v">${money(a.thisYear)}</td></tr>`)
        .join("")}<tr class="t"><td colspan="3">Total</td><td class="v">${money(w.totals.assetCost)}</td><td class="v">${money(w.assets.reduce((s, a) => s + a.thisYear, 0))}</td></tr></table>`
    : `<p class="sub">No assets in use this year.</p>`;
  const otherTotal = w.otherExpenses.reduce((s, o) => s + o.amount, 0);
  const otherTable = w.otherExpenses.length
    ? `<table>${w.otherExpenses.map((o) => `<tr><td>${esc(o.label)}</td><td class="v">${money(o.amount)}</td></tr>`).join("")}<tr class="t"><td>Other expenses (excluding expenses listed above).</td><td class="v">${money(otherTotal)}</td></tr></table>`
    : `<p class="sub">None this year.</p>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${c.text};font-size:11.5px;margin:28px}
h1{font-size:20px;margin:0 0 4px} h2{font-size:13px;margin:20px 0 6px}
.sub{color:${c.textSub};margin:2px 0} table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid ${c.border};padding:6px 4px;text-align:left;vertical-align:top}
.v{text-align:right;font-weight:600;white-space:nowrap} .blank{color:${c.textSub};font-weight:400;font-style:italic}
.h{font-weight:700;padding-top:10px} .t td{font-weight:700}
.list th{font-size:10.5px;color:${c.textSub}} .foot{margin-top:24px;color:${c.textSub};font-size:10px}
.page{page-break-after:always} .note{border:1px solid ${c.border};padding:8px 10px;margin:12px 0}
</style></head><body>
<div class="page">
${head(intro)}
${tt03Note ? `<p class="note">${esc(tt03Note)}</p>` : ""}
<h2>Company/Close Corporation Particulars</h2>
${table(w.particulars)}
<p class="sub">${esc(FORM_NAME[w.form])} form. ${esc(w.formNote)}</p>
${w.sbc ? section(w.sbc) : ""}
${w.balanceSection ? section(w.balanceSection) : `<h2>Balance Sheet</h2>`}
${w.balanceSection ? "" : w.balanceSheet.length
  ? `<table>${w.balanceSheet.map((l) => `<tr><td>${esc(l.side === "asset" ? "Assets" : "Liabilities")}: ${esc(l.label)}</td><td class="v">${money(l.rands)}</td></tr>`).join("")}</table>
<p class="sub">Loans between the company and its owners at the year end, from your records. Add them to the other balances if the field already has an amount. Everything else comes from the company's signed annual financial statements.</p>`
  : `<p class="sub">From the company's signed annual financial statements. MyExpense does not prepare a balance sheet.</p>`}
${section(w.incomeStatement[0])}
${foot(1)}
</div>
<div class="page">
${head(intro)}
${section(w.incomeStatement[1])}
${section(w.taxComputation)}
${w.capitalGains ? section(w.capitalGains) : ""}
${foot(2)}
</div>
<div>
${head("Supporting schedules. Not part of the ITR14.")}
<h2>Schedule: assets behind the allowances</h2>
${assetTable}
<h2>Schedule: other expenses (R)</h2>
${otherTable}
<h2>Not on the ITR14: MyExpense estimate (R)</h2>
<table><tr><td>${esc(w.estimate.basis)}, on R ${money(w.estimate.taxableIncome)}</td><td class="v">${money(w.estimate.tax)}</td></tr></table>
<p class="sub">This worksheet helps you or your accountant fill in the ITR14. It does not send anything to SARS. SARS also needs the company's signed annual financial statements.</p>
<p class="sub">Field names from ${esc(ITR14_GUIDE_SOURCE)}, checked ${esc(ITR14_GUIDE_CHECKED)}.</p>
${foot(3)}
</div>
</body></html>`;
}
