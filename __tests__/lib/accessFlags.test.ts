import { deriveProfileFlags, GRACE_PERIOD_DAYS, SIGNED_OUT_FLAGS } from "@/lib/accessFlags";
import { TERMS_VERSION } from "@/constants/legal";

const NOW = Date.parse("2026-11-06T12:00:00Z");
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

describe("deriveProfileFlags", () => {
  it("promo user: full access, not paying, so offered an upgrade", () => {
    const f = deriveProfileFlags({ subscription: "free", promo_expires_at: iso(NOW + 14 * DAY), work_type: "freelancer" }, NOW);
    expect(f.isPremium).toBe(true); // scanning etc. stays unlimited
    expect(f.hasPaidSubscription).toBe(false); // upgrade button + paywall shown
    expect(f.isPromo).toBe(true);
    expect(f.promoExpiresAt).toBe(iso(NOW + 14 * DAY));
  });

  it("free user after the promo ends: no access, offered an upgrade", () => {
    const f = deriveProfileFlags({ subscription: "free", promo_expires_at: iso(NOW - DAY) }, NOW);
    expect(f.isPremium).toBe(false); // free limit enforced
    expect(f.hasPaidSubscription).toBe(false);
    expect(f.isPromo).toBe(false);
  });

  it("paid user: access and paying, no upgrade offered", () => {
    const f = deriveProfileFlags({ subscription: "pro" }, NOW);
    expect(f.isPremium).toBe(true);
    expect(f.hasPaidSubscription).toBe(true);
    expect(f.isPromo).toBe(false);
  });

  it("paid user who also has a promo date is treated as paying, not promo", () => {
    const f = deriveProfileFlags({ subscription: "pro", promo_expires_at: iso(NOW + DAY) }, NOW);
    expect(f.hasPaidSubscription).toBe(true);
    expect(f.isPromo).toBe(false);
  });

  it("dev user: unchanged, full access and never a promo", () => {
    const f = deriveProfileFlags({ is_dev_user: true, subscription: "free", promo_expires_at: iso(NOW + DAY) }, NOW);
    expect(f.isDevUser).toBe(true);
    expect(f.isPremium).toBe(true);
    expect(f.isPromo).toBe(false);
  });

  it("failed payment inside the grace period keeps access and counts as paying", () => {
    const f = deriveProfileFlags({ subscription: "pro", billing_issue_detected_at: iso(NOW - 2 * DAY) }, NOW);
    expect(f.isPremium).toBe(true);
    expect(f.hasPaidSubscription).toBe(true);
    expect(f.billingIssueDetectedAt).not.toBeNull();
    expect(f.isAccessBlocked).toBe(false);
  });

  it("failed payment past the grace period blocks access and stops counting as paying", () => {
    const f = deriveProfileFlags(
      { subscription: "pro", billing_issue_detected_at: iso(NOW - (GRACE_PERIOD_DAYS + 1) * DAY) },
      NOW,
    );
    expect(f.isPremium).toBe(false);
    expect(f.hasPaidSubscription).toBe(false);
    expect(f.isAccessBlocked).toBe(true);
  });

  it("a missing row gives signed-out style flags and no profile-setup redirect", () => {
    expect(deriveProfileFlags(null, NOW)).toEqual(SIGNED_OUT_FLAGS);
  });

  describe("terms", () => {
    it("never accepted: not accepted, not an older version", () => {
      const f = deriveProfileFlags({ subscription: "free" }, NOW);
      expect(f.termsKnown).toBe(true);
      expect(f.termsAccepted).toBe(false);
      expect(f.acceptedOlderTerms).toBe(false);
    });

    it("accepted before versions were recorded counts as version 1, so must accept again", () => {
      const f = deriveProfileFlags({ terms_accepted_at: iso(NOW - DAY), terms_version: null }, NOW);
      expect(TERMS_VERSION).toBeGreaterThan(1);
      expect(f.termsAccepted).toBe(false);
      expect(f.acceptedOlderTerms).toBe(true);
    });

    it("accepted the current version", () => {
      const f = deriveProfileFlags({ terms_accepted_at: iso(NOW), terms_version: TERMS_VERSION }, NOW);
      expect(f.termsAccepted).toBe(true);
      expect(f.acceptedOlderTerms).toBe(false);
    });

    it("a version number without an acceptance time does not count", () => {
      const f = deriveProfileFlags({ terms_accepted_at: null, terms_version: TERMS_VERSION }, NOW);
      expect(f.termsAccepted).toBe(false);
    });

    it("profile didn't load: terms unknown, so nobody is sent to the terms screen", () => {
      const f = deriveProfileFlags(null, NOW);
      expect(f.termsKnown).toBe(false);
      expect(f.termsAccepted).toBe(false);
    });
  });

  describe("Pro through a company plan (Growth owner, anyone on Plus)", () => {
    it("unlocks everything without counting as paying personally", () => {
      const f = deriveProfileFlags({ subscription: "free" }, NOW, true);
      expect(f.hasCompanyPro).toBe(true);
      expect(f.isPremium).toBe(true);
      expect(f.hasPaidSubscription).toBe(false);
    });

    it("is off by default", () => {
      const f = deriveProfileFlags({ subscription: "free" }, NOW);
      expect(f.hasCompanyPro).toBe(false);
      expect(f.isPremium).toBe(false);
    });

    it("needs a loaded profile", () => {
      const f = deriveProfileFlags(null, NOW, true);
      expect(f.hasCompanyPro).toBe(false);
      expect(f.isPremium).toBe(false);
    });

    it("keeps access when personal Pro's grace period has run out", () => {
      const f = deriveProfileFlags(
        { subscription: "pro", billing_issue_detected_at: iso(NOW - (GRACE_PERIOD_DAYS + 1) * DAY) },
        NOW,
        true,
      );
      expect(f.isAccessBlocked).toBe(false);
      expect(f.isPremium).toBe(true);
    });

    it("is not shown as a promo", () => {
      const f = deriveProfileFlags({ promo_expires_at: iso(NOW + DAY) }, NOW, true);
      expect(f.isPromo).toBe(false);
    });

    it("signed out has none", () => {
      expect(SIGNED_OUT_FLAGS.hasCompanyPro).toBe(false);
    });
  });
});
