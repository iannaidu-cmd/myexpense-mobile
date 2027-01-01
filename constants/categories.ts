// ─── Canonical Category List ──────────────────────────────────────────────────
// Single source of truth for all expense categories across add-expense-manual,
// receipt-review, category-breakdown, and expenseService.
// Import from here — never define category names inline in screens.
// ─────────────────────────────────────────────────────────────────────────────

export interface Category {
  label: string;
  icon: string;
  code: string;
  deductible: boolean;
  partialCap?: number;
  /** One-line keyword hint shown in category pickers and fed into the OCR
   * prompt to disambiguate lookalike categories (e.g. connectivity bills vs
   * SaaS subscriptions). Keep short — this is a hint, not a description. */
  examples: string;
}

export const CATEGORIES: Category[] = [
  { label: "Travel & Transport",       icon: "car.fill",              code: "S11(a)",    deductible: true,  examples: "Flights, Uber/Bolt, parking, tolls, car hire" },
  { label: "Home Office",              icon: "house.fill",            code: "S11(a)/S23(b)", deductible: true, examples: "Rent for a dedicated home workspace (bond interest can't be claimed)" },
  { label: "Equipment & Tools",        icon: "wrench.fill",           code: "S11(e)",    deductible: true,  examples: "Laptop, monitor, printer, office furniture, tools, hardware" },
  { label: "Software & Subscriptions", icon: "gearshape.fill",        code: "S11(a)",    deductible: true,  examples: "Apps & SaaS — Netflix, Adobe, Microsoft 365, Canva, hosting, domains (not phone/internet bills)" },
  { label: "Meals & Entertainment",    icon: "fork.knife",            code: "S11(a)",    deductible: true, examples: "Client lunches, coffee meetings, work dinners" },
  { label: "Professional Fees",        icon: "doc.text.fill",         code: "S11(a)",    deductible: true,  examples: "Accountant, bookkeeper, lawyer, consultant invoices" },
  { label: "Utilities",                icon: "bolt.fill",             code: "S11(a)",    deductible: true,  examples: "Electricity, water, rates and taxes (not phone/internet)" },
  { label: "Marketing & Advertising",  icon: "megaphone.fill",        code: "S11(a)",    deductible: true,  examples: "Social media ads, flyers, business cards, website design" },
  { label: "Bank Charges",             icon: "building.columns.fill", code: "S11(a)",    deductible: true,  examples: "Monthly account fees, transaction fees, card fees" },
  { label: "Interest & Finance Charges", icon: "percent",             code: "S11(a)",    deductible: true,  examples: "Loan interest, overdraft interest, finance charges (not bank fees)" },
  { label: "Insurance",                icon: "shield.fill",           code: "S11(a)",    deductible: true,  examples: "Business, professional indemnity, asset insurance" },
  { label: "Rent",                     icon: "building.2.fill",       code: "S11(a)",    deductible: true,  examples: "Office or workspace rental (not home office)" },
  { label: "Repairs & Maintenance",    icon: "wrench.fill",           code: "S11(a)",    deductible: true,  examples: "Fixing equipment, office repairs, servicing" },
  { label: "Training & Education",     icon: "book.fill",             code: "S11(a)",    deductible: true,  examples: "Courses, workshops, conferences, certifications" },
  { label: "Telephone & Internet",     icon: "phone.fill",            code: "S11(a)",    deductible: true,  examples: "Airtime, data, fibre, ADSL, WiFi, ISP bills (Vodacom, MTN, Telkom, Cell C, RSAWeb)" },
  { label: "Vehicle Expenses",         icon: "car.fill",              code: "S11(a)",    deductible: true,  examples: "Fuel, insurance, services, licence, finance charges (you claim the work share from your logbook)" },
  // Not a business expense: claimed as a medical tax credit in the ITR12's
  // medical section (codes 4005 / 4020 / 4034). Always saved with
  // is_deductible = false so it never reaches a business total.
  { label: "Medical",                  icon: "cross.case.fill",       code: "S6A/S6B",   deductible: false, examples: "Doctor, dentist, pharmacy, optometrist, medical aid contributions (claimed as a medical tax credit)" },
  { label: "Retirement Annuity",       icon: "chart.bar.fill",        code: "S11F",      deductible: true,  examples: "Retirement annuity contributions" },
  { label: "Personal / Other",         icon: "person.fill",           code: "N/A",       deductible: false, examples: "Non-business or personal expenses (not tax-deductible)" },
];

// Keyed lookup for service-layer caps (fraction of amount that is deductible).
// Empty today. Meals & entertainment used to carry an 80% cap citing
// "S23(o)", but s23(o) only bars bribes, corrupt payments and fines. A
// self-employed person claims business entertainment in full under s11(a);
// only its VAT is never claimable (lib/vat.ts). The s23(m) limits are for
// salaried employees, a Phase 2 concern.
export const CATEGORY_PARTIAL_CAPS: Record<string, number> = Object.fromEntries(
  CATEGORIES.filter((c) => c.partialCap !== undefined).map((c) => [c.label, c.partialCap!]),
);

export const NON_DEDUCTIBLE_LABEL = "Personal / Other";

// ─── Company categories (Phase 2, C11) ────────────────────────────────────────
// The picker while a company is open (lib/workspace.ts). A company has no
// home office, medical or retirement annuity of its own, so those are left
// out; five company costs join. All are s11(a) running costs except trading
// stock (s11(a) with s22 at year end) and bad debts (s11(i)).
export const COMPANY_ONLY_CATEGORIES: Category[] = [
  { label: "Salaries and wages",          icon: "person.badge.fill",    code: "S11(a)",       deductible: true, examples: "Pay for staff, including directors on the payroll" },
  { label: "UIF and SDL",                 icon: "building.columns.fill", code: "S11(a)",      deductible: true, examples: "The company's own UIF and skills development levy" },
  { label: "Staff training",              icon: "graduationcap.fill",          code: "S11(a)",       deductible: true, examples: "Courses and training for staff" },
  { label: "Trading stock and materials", icon: "briefcase.fill",       code: "S11(a)/S22",   deductible: true, examples: "Stock to sell, and materials used to make it" },
  { label: "Bad debts",                   icon: "exclamationmark.circle",code: "S11(i)",       deductible: true, examples: "Money a client owes that you won't get, already counted as income" },
];

// ─── Business costs for people (Phase 2, F12) ─────────────────────────────────
// Three costs a person who works for themselves can claim, shown only with
// the phase2_breaks flag. On the ITR12 (business section): staff costs go in
// "Salaries and Wages", bad debts in "Bad Debts", and stock and materials in
// "Cost of Sales" above Gross Profit (lib/itr12Summary.ts). A bad debt is
// always written off against income already added (app/bad-debt.tsx).
export const STAFF_COSTS_CATEGORY = "Staff costs";
export const STOCK_CATEGORY = "Stock and materials";
export const BAD_DEBTS_CATEGORY = "Bad debts";

// Phase 2, extra 2: a cost of a rental property (lib/rental.ts). Never in the
// picker: made on the rental property screens, with the SARS rental field in
// sars_field. Declared in the ITR12 rental section, not the business one.
export const RENTAL_CATEGORY = "Rental property";
/** Phase 2 (extra 4): the year's allowances on things you own, in the
 *  category breakdown. Not a category you can pick for an expense. */
export const PERSONAL_ASSETS_CATEGORY = "Things you own";

export const PERSONAL_BUSINESS_CATEGORIES: Category[] = [
  { label: STAFF_COSTS_CATEGORY, icon: "person.badge.fill",      code: "S11(a)",     deductible: true, examples: "Wages you pay staff, UIF, the skills levy (SDL) and staff training" },
  { label: STOCK_CATEGORY,       icon: "briefcase.fill",         code: "S11(a)/S22", deductible: true, examples: "Goods you resell and materials used to make or deliver your work" },
  { label: BAD_DEBTS_CATEGORY,   icon: "exclamationmark.circle", code: "S11(i)",     deductible: true, examples: "Invoices you already counted as income that will not be paid" },
];

const NOT_FOR_COMPANIES = new Set(["Home Office", "Medical", "Retirement Annuity"]);

export const COMPANY_CATEGORIES: Category[] = [
  ...CATEGORIES.filter((c) => !NOT_FOR_COMPANIES.has(c.label) && c.label !== NON_DEDUCTIBLE_LABEL),
  ...COMPANY_ONLY_CATEGORIES,
  ...CATEGORIES.filter((c) => c.label === NON_DEDUCTIBLE_LABEL),
];

/**
 * Most used first: how many expenses use each category across MyExpense
 * (counted 31 Dec 2026, people's own expenses, not companies). The three F12
 * costs had no use yet, so they follow the used ones; Retirement Annuity
 * had none either and stays last. Used for the Phase 2 list only.
 */
export const CATEGORY_ORDER_BY_USE: string[] = [
  "Personal / Other",
  "Meals & Entertainment",
  "Vehicle Expenses",
  "Travel & Transport",
  "Telephone & Internet",
  "Equipment & Tools",
  "Bank Charges",
  "Software & Subscriptions",
  "Utilities",
  "Marketing & Advertising",
  "Home Office",
  "Professional Fees",
  "Training & Education",
  "Repairs & Maintenance",
  "Medical",
  "Insurance",
  "Rent",
  "Interest & Finance Charges",
  STAFF_COSTS_CATEGORY,
  STOCK_CATEGORY,
  BAD_DEBTS_CATEGORY,
  "Retirement Annuity",
];

/**
 * The picker list for the open workspace. With phase2_breaks on, a person's
 * list adds the three F12 business costs and is sorted most used first
 * (CATEGORY_ORDER_BY_USE). Bad debts is left out where no income can be
 * picked (receipts, bank lines).
 */
export function categoriesForWorkspace(
  companyOpen: boolean,
  breaks = false,
  opts: { badDebts?: boolean } = {},
): Category[] {
  if (companyOpen) return COMPANY_CATEGORIES;
  if (!breaks) return CATEGORIES;
  const extra = PERSONAL_BUSINESS_CATEGORIES.filter((c) => opts.badDebts !== false || c.label !== BAD_DEBTS_CATEGORY);
  const rank = (label: string) => {
    const i = CATEGORY_ORDER_BY_USE.indexOf(label);
    return i === -1 ? CATEGORY_ORDER_BY_USE.length : i;
  };
  return [...CATEGORIES, ...extra].sort((a, b) => rank(a.label) - rank(b.label));
}
