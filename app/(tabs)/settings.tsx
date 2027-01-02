import { BiometricToggle } from "@/components/BiometricToggle";
import { ConfirmModal } from "@/components/ConfirmModal";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { isEnabled } from "@/lib/featureFlags";
import { EARNING_CHOICES, effectiveEarningType } from "@/lib/roles";
import { getCurrentTaxYear } from "@/lib/taxRules";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { floorRatio, useHomeOfficeStore } from "@/stores/homeOfficeStore";
import { colour, radius, space, typography } from "@/tokens";
import * as Application from "expo-application";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import { ShareTripLogSheet } from "@/components/TeamHome";
import { showNotice } from "@/components/NoticeHost";
import { teamService } from "@/services/teamService";
import { membershipHasClaims, useTeam } from "@/stores/teamStore";

type MeItem = {
  icon: string; label: string; sub: string; route: string; value?: string;
  toggle?: "side_income" | "share_logbook" | "own_salary";
  /** A row that does something on tap instead of opening a screen. */
  action?: "leave_company";
};

const BASE_SECTIONS: {
  title: string;
  items: MeItem[];
}[] = [
  {
    title: "Account",
    items: [
      { icon: "person.fill",    label: "My profile",      sub: "Name, email, business details",  route: "/profile"                },
      { icon: "creditcard.fill",label: "Subscription",    sub: "Free plan · Upgrade to Pro",     route: "/paywall-upgrade"        },
      { icon: "doc.text.fill",  label: "VAT",              sub: "Registration & VAT summary",     route: "/vat-summary"            },
      { icon: "folder.fill",    label: "Bank accounts",   sub: "Manage your banking details",    route: "/bank-accounts"          },
      { icon: "tray.and.arrow.up.fill", label: "Import transactions", sub: "Import from a bank statement (CSV / OFX)", route: "/bank-import" },
    ],
  },
  {
    title: "Tax setup",
    items: [
      { icon: "house.fill", label: "Home office", sub: "Configure your home office deduction", route: "/home-office-setup" },
    ],
  },
  {
    title: "Tax guides",
    items: [
      { icon: "book.fill", label: "Deductibility guide", sub: "What qualifies as deductible", route: "/deductibility-guide" },
      { icon: "crown.fill", label: "Government concessions", sub: "Small business, working abroad, tax-free savings", route: "/government-concessions" },
    ],
  },
  {
    title: "Preferences",
    items: [
      { icon: "bell.fill",      label: "Notifications",   sub: "Reminders and SARS dates", route: "/notifications-settings" },
    ],
  },
  {
    title: "Security & privacy",
    items: [
      { icon: "lock.fill",      label: "Security",        sub: "Password, biometrics, sessions", route: "/security-settings"      },
      { icon: "lock.fill",      label: "Data & privacy",  sub: "POPIA compliance · Privacy policy", route: "/privacy"                },
    ],
  },
  {
    title: "Support",
    items: [
      { icon: "info.circle",    label: "Help & support",  sub: "FAQs & contact us",              route: "/help-support"           },
      { icon: "doc.text.fill",  label: "Terms of service",sub: "App terms & conditions",         route: "/terms"                  },
    ],
  },
];

export default function SettingsTabScreen() {
  const router = useRouter();
  const { user, signOut, isDevUser, hasPaidSubscription, hasCompanyPro, isPromo, refreshPremiumStatus, earningType, hasSideIncome, setSideIncome, paidByOwnCompany, setPaidByOwnCompany } = useAuthStore();
  const [savingSideIncome, setSavingSideIncome] = useState(false);
  // Phase 2: a company owner who is also a director and employee of it.
  const [savingOwnSalary, setSavingOwnSalary] = useState(false);
  const toggleOwnSalary = async (on: boolean) => {
    setSavingOwnSalary(true);
    try {
      await setPaidByOwnCompany(on);
    } catch {
      // Not saved (offline): the switch stays where it was.
    } finally {
      setSavingOwnSalary(false);
    }
  };
  const toggleSideIncome = async (on: boolean) => {
    setSavingSideIncome(true);
    try {
      await setSideIncome(on);
    } catch {
      // Not saved (offline): the switch stays where it was.
    } finally {
      setSavingSideIncome(false);
    }
  };
  const phase2 = isEnabled("phase2_roles");
  // Phase 2, part 4 (D8): someone on a company's team.
  const { membership, setSharing, load: loadTeam } = useTeam();
  const [shareSheet, setShareSheet] = useState(false);
  const [savingShare, setSavingShare] = useState(false);
  const toggleShare = async (on: boolean) => {
    if (!membership) return;
    if (on) return setShareSheet(true);
    setSavingShare(true);
    try {
      await setSharing(false);
      showNotice({ title: `Stopped. ${membership.company_name} can no longer see your trip log.` });
    } catch {
      showNotice({ title: "Couldn't stop sharing", message: "Please check your internet connection and try again." });
    } finally {
      setSavingShare(false);
    }
  };
  const leaveCompany = () => {
    if (!membership) return;
    showNotice({
      title: `Leave ${membership.company_name}?`,
      message: "You can no longer send them claims, and they no longer see your trip log. Your own records stay yours.",
      confirmLabel: "Leave",
      cancelLabel: "Stay",
      destructive: true,
      onConfirm: async () => {
        try {
          await teamService.leave(membership.company_id);
          await loadTeam(true);
          showNotice({ title: `You left ${membership.company_name}.` });
        } catch {
          showNotice({ title: "Couldn't leave the company", message: "Please check your internet connection and try again." });
        }
      },
    });
  };
  const { setting: homeOfficeSetting, load: loadHomeOffice } = useHomeOfficeStore();
  const [fullName, setFullName] = useState("");
  // "business" has no matching RevenueCat product/entitlement yet, intentional
  // scaffolding for a future business-tier plan, not reachable via any current
  // purchase flow. Keep the type and label in place until that plan ships.
  const [subscription, setSubscription] = useState<"free" | "pro" | "business">("free");
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);

  // Access state is otherwise only read at launch, re-check on every visit so a
  // subscription that expired mid-session doesn't keep showing as active.
  useFocusEffect(
    useCallback(() => {
      refreshPremiumStatus().catch(console.warn);
    }, [refreshPremiumStatus]),
  );

  useEffect(() => {
    if (!user) return;
    loadHomeOffice(user.id);
    profileService.getProfile(user.id).then((p) => {
      if (p) {
        setFullName(p.full_name ?? "");
        setSubscription(p.subscription ?? "free");
      }
    }).catch(() => {}); // network blip, keep the placeholder (Sentry REACT-NATIVE-H)
  }, [user]);

  const initials =
    fullName.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) ||
    (user?.email?.[0]?.toUpperCase() ?? "?");

  const planLabel =
    isDevUser ? "Developer account" :
    subscription === "pro" ? "Pro plan · Active" :
    subscription === "business" ? "Business plan · Active" : "Free plan";

  // Phase 2 (A3): everyone gets "How you earn" under My profile, Notifications
  // opens their SARS dates, and Government concessions is called Tax breaks.
  // Employees don't get the business rows (VAT, bank accounts, statement
  // import, home office setup), as in the prototype's employee Me tab. Their
  // records stay; switching back to Self-employed brings the rows back.
  const side = useSideRole();
  const isEmployee = phase2 && side === "employee";
  // C7, C9: an employer with a company open gets its details and plans.
  const company = useActiveCompany();
  const companyRows: MeItem[] = company && effectiveEarningType(earningType) === "employer"
    ? [
        { icon: "building.2.fill", label: "Company details", sub: company.name, route: "/company-details" },
        { icon: "crown.fill", label: "Business plans", sub: "Starter, Growth and Plus", route: "/company-plans" },
        { icon: "dollarsign.circle.fill", label: "Dividends", sub: "Dividends tax and the DTR01", route: "/dividends" },
        ...(isEnabled("phase2_breaks")
          ? [{ icon: "arrow.left.arrow.right", label: "Loans with owners", sub: "Money lent to or by the company", route: "/owner-loans" }]
          : []),
      ]
    : [];
  const BUSINESS_ROUTES = ["/vat-summary", "/bank-accounts", "/bank-import", "/home-office-setup"];
  // With a company open, rows that only apply to the person's own tax are
  // left out: home office, the personal deductibility guide, bank details for
  // the ITR12, and statement import (it applies personal home office and phone
  // shares). They come back on the personal profile. VAT stays: it opens the
  // company's VAT position.
  const companyOpen = companyRows.length > 0;
  const memberRows: MeItem[] = membership && !companyOpen
    ? [
        ...(membershipHasClaims(membership)
          ? [{ icon: "building.2.fill", label: "Company claims", sub: membership.company_name, route: "/my-claims" }]
          : []),
        ...(membership.role === "admin" && membershipHasClaims(membership)
          ? [{ icon: "tray.full.fill", label: "Claims to pay back", sub: membership.company_name, route: "/claims-inbox" }]
          : []),
        {
          icon: "car.fill",
          label: "Share trip log with my company",
          sub: membership.shares_logbook ? `${membership.company_name} can see it` : "Not shared",
          route: "",
          toggle: "share_logbook" as const,
        },
        { icon: "arrow.right.square.fill", label: `Leave ${membership.company_name}`, sub: "Your own records stay yours", route: "", action: "leave_company" as const },
      ]
    : [];
  const PERSONAL_ONLY_ROUTES = ["/bank-accounts", "/bank-import", "/home-office-setup", "/deductibility-guide"];
  const sections = phase2
    ? BASE_SECTIONS.map((section) => ({
        ...section,
        items: section.items.flatMap((item) => {
          if (isEmployee && BUSINESS_ROUTES.includes(item.route)) return [];
          if (companyOpen && PERSONAL_ONLY_ROUTES.includes(item.route)) return [];
          if (companyOpen && item.route === "/vat-summary") return [{ ...item, sub: "The company's VAT position" }];
          // Extra 4: a self-employed person's own asset list, next to Home office.
          if (item.route === "/home-office-setup" && !companyOpen && side === "self_employed" && isEnabled("phase2_breaks"))
            return [
              item,
              { icon: "briefcase.fill", label: "Things you own", sub: "Laptops, tools and other work items", route: "/assets" },
              // SARS coverage: a sole proprietor who employs staff files the
              // same EMP201 and EMP501 as a company (app/payroll.tsx).
              { icon: "person.badge.fill", label: "Payroll", sub: "If you employ staff: PAYE, UIF and SDL", route: "/payroll" },
            ];
          if (item.route === "/profile")
            return [
              isEmployee ? { ...item, sub: "Name, email, tax number, medical aid" } : item,
              {
                icon: "arrow.left.arrow.right",
                label: "How you earn",
                sub: "",
                value: EARNING_CHOICES[effectiveEarningType(earningType)].label,
                route: "/role-change",
              },
              ...companyRows,
              ...memberRows,
              // An owner can also be a director and employee of their company.
              ...(effectiveEarningType(earningType) === "employer" && isEnabled("phase2_employee")
                ? [{
                    icon: "person.badge.fill",
                    label: "My company pays me a salary",
                    sub: "As a director or employee. Me then shows your IRP5 and PAYE",
                    route: "",
                    toggle: "own_salary" as const,
                  }]
                : []),
              // B10: employees can add side income (phase2_employee builds).
              ...(isEmployee && isEnabled("phase2_employee")
                ? [{
                    icon: "plus.circle.fill",
                    label: "I also earn on the side",
                    sub: "Adds a place for side income and expenses",
                    route: "",
                    toggle: "side_income" as const,
                  }]
                : []),
            ];
          if (item.route === "/notifications-settings") return [{ ...item, route: "/sars-dates" }];
          if (item.route === "/government-concessions")
            return [{
              ...item,
              label: "Tax breaks",
              sub: isEmployee
                ? "Working abroad and tax-free savings"
                : earningType === "employer"
                  ? (isEnabled("phase2_company") ? "Small company rates, turnover tax and more" : "Small companies and new machinery")
                  : "New machinery and tax-free savings",
            },
            // SARS coverage: anyone can sell shares, crypto or property, so
            // every person (no company open) gets the capital gains list.
            ...(!companyOpen && isEnabled("phase2_breaks")
              ? [{ icon: "arrow.left.arrow.right", label: "Things you sold", sub: "Shares, crypto, property", route: "/things-sold" }]
              : [])];
          return [item];
        }),
      })).filter((section) => section.items.length > 0)
    : BASE_SECTIONS;

  const SECTIONS = sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      if (item.route === "/paywall-upgrade") {
        // Offer the upgrade unless they actually pay. isPremium also covers
        // the sign-up promo, so it can't decide this.
        return {
          ...item,
          sub: isDevUser
            ? "Developer access · All features unlocked"
            : hasPaidSubscription
            ? "Pro plan · Active"
            : hasCompanyPro
            ? "Pro · Included with your company plan"
            : isPromo
            ? "Free trial · Upgrade to Pro"
            : "Free plan · Upgrade to Pro",
          route: hasPaidSubscription || isDevUser || hasCompanyPro ? "/subscription-manage" : "/paywall-upgrade?from=settings",
        };
      }
      if (item.route === "/home-office-setup") {
        const ratio = floorRatio(homeOfficeSetting);
        return {
          ...item,
          sub: homeOfficeSetting
            ? `Floor ratio: ${(ratio * 100).toFixed(1)}% · ${homeOfficeSetting.officeM2}m² of ${homeOfficeSetting.totalM2}m²`
            : "Configure your home office deduction",
        };
      }
      return item;
    }),
  }));

  const handleSignOut = () => setShowSignOutConfirm(true);

  const confirmSignOut = async () => {
    setShowSignOutConfirm(false);
    await signOut();
    router.replace("/onboarding-step-1");
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: space["5xl"] }}
        showsVerticalScrollIndicator={false}
      >
        {/* Page title */}
        <Text style={{ fontSize: 38, fontWeight: "700", letterSpacing: -1.2, marginBottom: 18, color: colour.text }}>
          My <Text style={{ color: colour.primary }}>settings</Text>
        </Text>

        {/* Noir profile card */}
        <View style={{
          backgroundColor: colour.noir, borderRadius: radius.xl,
          padding: 14, paddingHorizontal: 16,
          flexDirection: "row", alignItems: "center", gap: 12,
          marginBottom: 18, overflow: "hidden",
        }}>
          <View style={{
            position: "absolute", width: 110, height: 110, borderRadius: 55,
            backgroundColor: colour.primary, opacity: 0.5, top: -30, right: -30,
          }} />
          <View style={{
            width: 46, height: 46, borderRadius: 23,
            backgroundColor: colour.primary,
            alignItems: "center", justifyContent: "center",
          }}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colour.onNoir }}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.onNoir, letterSpacing: -0.3 }}>
              {fullName || "My Profile"}
            </Text>
            <Text style={{ fontSize: 11.5, color: colour.onNoir2, marginTop: 3, fontWeight: "500" }}>
              {user?.email} · {planLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => router.push("/profile" as any)}
            style={{
              backgroundColor: "rgba(255,255,255,0.14)",
              paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: colour.onNoir }}>Edit</Text>
          </TouchableOpacity>
        </View>

        {/* Biometric toggle */}
        <View style={{ marginBottom: space.sm }}>
          <BiometricToggle />
        </View>

        {/* Sections */}
        {SECTIONS.map((section) => (
          <View key={section.title} style={{ marginBottom: space.lg }}>
            <Text style={{
              fontSize: 11, textTransform: "uppercase", color: colour.textSub,
              letterSpacing: 0.8, marginBottom: 10, marginLeft: 4, fontWeight: "600",
            }}>
              {section.title}
            </Text>
            <View style={{
              backgroundColor: colour.white, borderRadius: radius.md,
              borderWidth: 1, borderColor: colour.borderLight, overflow: "hidden",
            }}>
              {section.items.map((item, i) => (
                <TouchableOpacity
                  key={item.label}
                  disabled={!item.route && !item.toggle && !item.action}
                  activeOpacity={item.route || item.toggle || item.action ? 0.7 : 1}
                  onPress={() =>
                    item.toggle === "side_income"
                      ? !savingSideIncome && toggleSideIncome(!hasSideIncome)
                      : item.toggle === "own_salary"
                        ? !savingOwnSalary && toggleOwnSalary(!paidByOwnCompany)
                      : item.toggle === "share_logbook"
                        ? !savingShare && toggleShare(!membership?.shares_logbook)
                        : item.action === "leave_company"
                          ? leaveCompany()
                          : item.route ? router.push(item.route as any) : undefined}
                  style={{
                    flexDirection: "row", alignItems: "center",
                    padding: 12, paddingHorizontal: 14,
                    borderBottomWidth: i < section.items.length - 1 ? 1 : 0,
                    borderBottomColor: colour.borderLight,
                  }}
                >
                  <View style={{
                    width: 30, height: 30, borderRadius: radius.pill,
                    backgroundColor: "transparent",
                    alignItems: "center", justifyContent: "center", marginRight: 12,
                  }}>
                    <IconSymbol name={item.icon as any} size={14} color={colour.accentDeep} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
                      {item.label}
                    </Text>
                    {!!item.sub && (
                      <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 2, fontWeight: "500" }}>
                        {item.sub}
                      </Text>
                    )}
                  </View>
                  {!!item.value && (
                    <Text style={{ fontSize: 12, color: colour.textSub, fontWeight: "500", marginRight: 8 }}>
                      {item.value}
                    </Text>
                  )}
                  {item.toggle === "side_income" && (
                    <Switch
                      value={hasSideIncome}
                      disabled={savingSideIncome}
                      onValueChange={toggleSideIncome}
                      trackColor={{ false: colour.border, true: colour.primary }}
                      thumbColor={colour.white}
                      accessibilityLabel="I also earn on the side"
                    />
                  )}
                  {item.toggle === "own_salary" && (
                    <Switch
                      value={paidByOwnCompany}
                      disabled={savingOwnSalary}
                      onValueChange={toggleOwnSalary}
                      trackColor={{ false: colour.border, true: colour.primary }}
                      thumbColor={colour.white}
                      accessibilityLabel="My company pays me a salary"
                    />
                  )}
                  {item.toggle === "share_logbook" && (
                    <Switch
                      value={!!membership?.shares_logbook}
                      disabled={savingShare}
                      onValueChange={toggleShare}
                      trackColor={{ false: colour.border, true: colour.primary }}
                      thumbColor={colour.white}
                      accessibilityLabel="Share trip log with my company"
                    />
                  )}
                  {!!item.route && (
                    <Text style={{ color: colour.textSub, fontSize: 16 }}>›</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        {/* App info */}
        <View style={{ marginBottom: space.lg }}>
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.md,
            padding: space.lg, borderWidth: 1, borderColor: colour.borderLight,
          }}>
            {[
              { label: "Version",       value: Application.nativeApplicationVersion ?? "Unknown" },
              { label: "Compliance",    value: "POPIA ✓", valueColor: colour.accentDeep },
              { label: "Tax standard",  value: `SARS ITR12 ${getCurrentTaxYear()}` },
            ].map((row, i, arr) => (
              <View key={row.label} style={{
                flexDirection: "row", justifyContent: "space-between",
                marginBottom: i < arr.length - 1 ? space.sm : 0,
              }}>
                <Text style={{ ...typography.bodyS, color: colour.textSub }}>{row.label}</Text>
                <Text style={{ ...typography.bodyS, color: (row as any).valueColor ?? colour.text }}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Sign out */}
        <TouchableOpacity
          onPress={handleSignOut}
          style={{
            borderRadius: radius.pill, borderWidth: 1.5, borderColor: colour.danger,
            height: 52, alignItems: "center", justifyContent: "center",
          }}
        >
          <Text style={{ ...typography.btnL, color: colour.danger }}>Sign out</Text>
        </TouchableOpacity>
        <Text style={{
          ...typography.caption, color: colour.textSub,
          textAlign: "center", marginTop: space.lg,
        }}>
          MyExpense (PTY) Ltd · Cape Town, South Africa
        </Text>
      </ScrollView>
      {membership && (
        <ShareTripLogSheet visible={shareSheet} companyName={membership.company_name} onClose={() => setShareSheet(false)} />
      )}
      <ConfirmModal
        visible={showSignOutConfirm}
        title="Sign out"
        message="Are you sure you want to sign out of your account?"
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        onConfirm={confirmSignOut}
        onCancel={() => setShowSignOutConfirm(false)}
        icon="arrow.right.square.fill"
      />
    </SafeAreaView>
  );
}
