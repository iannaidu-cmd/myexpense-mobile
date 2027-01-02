// Phase 2, extra 2: rental property (people only, behind phase2_breaks).
//
// Rent received and the costs of each property, set out the way the ITR12
// "Local Rental Income" section asks for them, one block per property:
// Rental Income, then the expenditure fields in SARS's order, the total, and
// Taxable Profit (4210) or Taxable Loss (4211).
//
// Rent is income with source "Rental Income" and a rental_property_id. A
// rental cost is an expense in the "Rental property" category, with the
// SARS field saved in sars_field and a rental_property_id. Rental costs are
// left out of the business section (lib/itr12Summary.ts buildExpenditure),
// and still come off income in the estimate like any other deductible cost.
//
// Pure functions only (no Supabase, no React), shared by the screens, the
// PDF pack, the CSV and the in-app preview.
import { RENTAL_CATEGORY } from "@/constants/categories";

/** Source (ITR12 guide, Local Rental Income): SARS IT-AE-36-G05, checked 1 Jan 2027. */
export const RENTAL_FIELDS = [
  "Agency Fees",
  "Bad Debts",
  "Accounting Fees",
  "Depreciation",
  "Electricity / Rates and Taxes",
  "Other",
  "Interest / Finance Charges",
  "Levies Paid",
  "Repairs / Maintenance",
  "Insurance",
] as const;
export type RentalField = (typeof RENTAL_FIELDS)[number];

export const RENTAL_INCOME_SOURCE = "Rental Income";
export const RENTAL_SECTION_TITLE = "Local Rental Income";

/** The cost types a person picks from, in plain words, with the SARS field
 *  each one goes in. Most common first. */
export const RENTAL_COST_TYPES: { field: RentalField; title: string; sub: string }[] = [
  { field: "Interest / Finance Charges", title: "Bond interest", sub: "Only the interest on the bond for this property, not the amount you pay off" },
  { field: "Electricity / Rates and Taxes", title: "Rates, water and electricity", sub: "What you pay, not what the tenant pays" },
  { field: "Levies Paid", title: "Levies", sub: "Body corporate or estate levies" },
  { field: "Repairs / Maintenance", title: "Repairs and maintenance", sub: "Fixing what is there. Building on or improving is not claimable" },
  { field: "Insurance", title: "Insurance", sub: "Cover for this property and what you supply in it" },
  { field: "Agency Fees", title: "Letting agent fees", sub: "Fees for finding a tenant or managing the property" },
  { field: "Accounting Fees", title: "Accountant", sub: "Bookkeeping and tax work for this property" },
  { field: "Depreciation", title: "Wear and tear on items you supply", sub: "Furniture and appliances in the property. Not the building itself" },
  { field: "Bad Debts", title: "Rent that will not be paid", sub: "Rent you already added as income that the tenant will not pay" },
  { field: "Other", title: "Something else", sub: "Say what it was, for example advertising or legal fees" },
];

export const isRentalField = (f: string | null | undefined): f is RentalField =>
  (RENTAL_FIELDS as readonly string[]).includes(f ?? "");

export const rentalCostTitle = (f: string | null | undefined) =>
  RENTAL_COST_TYPES.find((t) => t.field === f)?.title ?? "Something else";

export const isRentalCost = (e: { category?: string | null }) => e.category === RENTAL_CATEGORY;

export const isRentalIncome = (i: { source?: string | null; rental_property_id?: string | null }) =>
  !!i.rental_property_id || /Rental Income/i.test(i.source ?? "");

interface RentalExpenseLike {
  amount: number | string;
  category?: string | null;
  sars_field?: string | null;
  vendor?: string | null;
  notes?: string | null;
  rental_property_id?: string | null;
}

interface RentalIncomeLike {
  amount: number | string;
  vat_amount?: number | string | null;
  source?: string | null;
  rental_property_id?: string | null;
}

export interface RentalProperty {
  id: string;
  name: string;
}

export interface RentalFieldRow {
  field: RentalField;
  amount: number;
  rands: number;
}

export interface RentalSection {
  /** Null for rent or costs not linked to a property. */
  propertyId: string | null;
  name: string;
  income: number;
  incomeRands: number;
  rows: RentalFieldRow[];
  /** "Description relating to other": what the "Other" costs were. */
  otherDescription: string | null;
  totalRands: number;
  /** Positive = Taxable Profit (4210), negative = Taxable Loss (4211). */
  resultRands: number;
}

export const NOT_LINKED_NAME = "Rent not linked to a property";

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const rands = (n: number) => Math.round(n);

/** Rent and costs for one property (or the unlinked group). */
export function rentalSection(
  property: RentalProperty | null,
  income: RentalIncomeLike[],
  expenses: RentalExpenseLike[],
): RentalSection {
  const amount = income.reduce((s, i) => s + num(i.amount) - num(i.vat_amount), 0);
  const byField = new Map<RentalField, number>();
  const otherWhat: string[] = [];
  for (const e of expenses) {
    const field: RentalField = isRentalField(e.sars_field) ? e.sars_field : "Other";
    byField.set(field, (byField.get(field) ?? 0) + num(e.amount));
    if (field === "Other") {
      const what = (e.notes || e.vendor || "").trim();
      if (what && !otherWhat.includes(what.toLowerCase())) otherWhat.push(what.toLowerCase());
    }
  }
  const rows = RENTAL_FIELDS.flatMap((field) => {
    const a = byField.get(field) ?? 0;
    return a > 0 ? [{ field, amount: a, rands: rands(a) }] : [];
  });
  const totalRands = rows.reduce((s, r) => s + r.rands, 0);
  const incomeRands = rands(amount);
  const other = otherWhat.join(", ");
  return {
    propertyId: property?.id ?? null,
    name: property?.name ?? NOT_LINKED_NAME,
    income: amount,
    incomeRands,
    rows,
    otherDescription: other ? other[0].toUpperCase() + other.slice(1) : null,
    totalRands,
    resultRands: incomeRands - totalRands,
  };
}

/**
 * One section per property that has rent or costs in the year, in the
 * order the properties were added, then any rent not linked to a property.
 * Properties with nothing in the year are left out, as SARS only wants the
 * ones that earned rent or had costs.
 */
export function buildRental(
  properties: RentalProperty[],
  income: RentalIncomeLike[],
  expenses: RentalExpenseLike[],
): RentalSection[] {
  const rent = income.filter(isRentalIncome);
  const costs = expenses.filter(isRentalCost);
  const known = new Set(properties.map((p) => p.id));
  const sections = properties
    .map((p) => rentalSection(
      p,
      rent.filter((i) => i.rental_property_id === p.id),
      costs.filter((e) => e.rental_property_id === p.id),
    ))
    .filter((s) => s.income > 0 || s.rows.length > 0);
  const loose = (id: string | null | undefined) => !id || !known.has(id);
  const looseRent = rent.filter((i) => loose(i.rental_property_id));
  const looseCosts = costs.filter((e) => loose(e.rental_property_id));
  if (looseRent.length || looseCosts.length) sections.push(rentalSection(null, looseRent, looseCosts));
  return sections;
}

/** Rental costs for the year, for the estimate. */
export const rentalCostsTotal = (expenses: RentalExpenseLike[]) =>
  expenses.filter(isRentalCost).reduce((s, e) => s + num(e.amount), 0);

/** "R 1 200 profit" / "R 300 loss" line for a property. */
export function rentalResultLabel(resultRands: number): string {
  const r = `R ${String(Math.abs(Math.round(resultRands))).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
  return resultRands < 0 ? `${r} loss` : `${r} profit`;
}

/** Problem with a new property name, or null. */
export function propertyNameError(name: string, existing: RentalProperty[], ignoreId?: string): string | null {
  const n = name.trim();
  if (!n) return "Give the property a name, for example its street address.";
  if (n.length > 80) return "Keep the name under 80 characters.";
  if (existing.some((p) => p.id !== ignoreId && p.name.trim().toLowerCase() === n.toLowerCase())) {
    return "You already have a property with this name.";
  }
  return null;
}
