// ─── ITR12 purpose categories for mileage trips ──────────────────────────────
// The category of a business trip. The SARS "reason for the trip" itself is
// the free-text note stored alongside it (mileage_trips.notes).
export const TRIP_PURPOSES = [
  { key: "client_visit", label: "Client Visit", itr12: "S11(a)" },
  { key: "supplier", label: "Supplier / Procurement", itr12: "S11(a)" },
  { key: "business_errand", label: "Business Errand", itr12: "S11(a)" },
  { key: "site_inspection", label: "Site Inspection", itr12: "S11(a)" },
  { key: "conference", label: "Conference / Event", itr12: "S11(a)" },
  { key: "office_supplies", label: "Office Supplies Run", itr12: "S11(a)" },
  { key: "other_business", label: "Other Business Travel", itr12: "S11(a)" },
];

export type TripPurpose = (typeof TRIP_PURPOSES)[number];

// Phase 2 (phase2_roles builds): plain names that fit employees and the
// self-employed alike, each with a short line and an icon
// (components/ui/BrandIcon.tsx). Live builds keep TRIP_PURPOSES above.
export const WORK_TRIP_PURPOSES = [
  { key: "client_visit", label: "Visit a client", sub: "Or a customer", icon: "people", itr12: "S11(a)" },
  { key: "work_site", label: "Work site", sub: "A branch or site", icon: "pin", itr12: "S11(a)" },
  { key: "work_errand", label: "Work errand", sub: "Collect or deliver", icon: "box", itr12: "S11(a)" },
  { key: "training", label: "Training", sub: "Or a conference", icon: "cap", itr12: "S11(a)" },
  { key: "other_work", label: "Other work travel", sub: "Say why below", icon: "globe", itr12: "S11(a)" },
];
