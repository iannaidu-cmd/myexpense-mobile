// ─── Legal: terms version and company details ────────────────────────────────
// TERMS_VERSION goes up by one every time the Terms of service change in a way
// users must agree to. Every signed-in user whose profiles.terms_version is
// lower is sent to the terms-accept screen (components/AuthGate.tsx) and
// can't continue until they accept. Each acceptance is also written to the
// terms_acceptances table, so there is a dated record per user per version.
//
// Version history (keep a dated .docx copy of every version):
//   1  15 July 2026      first published terms
//   2  2 December 2026   free plan, trials, cooling-off and annual plan rights
// ─────────────────────────────────────────────────────────────────────────────

export const TERMS_VERSION = 2;
export const TERMS_LAST_UPDATED = "2 December 2026";

// Details ECT Act section 43(1) requires on the place where Pro is sold.
// Phone and directors confirmed by the owner on 2 December 2026. A line with
// no value is not shown, so nothing unconfirmed is ever displayed.
export const COMPANY = {
  name: "MyExpense (Pty) Ltd",
  legalStatus: "private company registered in South Africa",
  registrationNumber: "2026/140774/07",
  address: "13 The Bend, Pinelands, 7405, Cape Town, South Africa",
  website: "www.myexpense.co.za",
  supportEmail: "hello@myexpense.co.za",
  privacyEmail: "privacy@myexpense.co.za",
  phone: "078 870 4905" as string,
  directors: ["Ian Naidu"] as string[],
};

// The terms that most affect users. Shown in a box at the top of the Terms of
// service and on the terms-accept screen, before the user agrees, so they are
// brought to the user's attention in a clear and prominent way (Consumer
// Protection Act section 49).
export const TERMS_KEY_POINTS: string[] = [
  "The free plan gives you 12 free uses in total. You only pay if you choose to buy Pro.",
  "Pro renews automatically every month or year until you cancel it in Google Play or the App Store.",
  "Pro starts as soon as you subscribe, so the 7-day cooling-off right for online purchases does not apply to it. If your plan has a free trial, cancel before it ends and you will not be charged.",
  "MyExpense helps you keep records and prepare your ITR12. It is not tax advice, and you are responsible for what you submit to SARS.",
  "Our liability to you is limited, as set out in section 11 of the Terms of service.",
];
