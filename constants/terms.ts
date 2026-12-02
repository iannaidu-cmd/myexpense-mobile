// Version of the Terms of Service in app/terms.tsx.
//
// Bump this whenever the terms change in a way users must agree to again.
// Every signed-in user whose profiles.terms_version is lower is sent to the
// terms-accept screen on their next app open (see components/AuthGate.tsx).
//
//   1  15 July 2026 terms (everyone who accepted before terms_version existed)
//   2  2 December 2026: section 5 rewritten (free plan, trials, promo access,
//      cancellation, 7-day cooling-off and refunds)
export const CURRENT_TERMS_VERSION = 2;
