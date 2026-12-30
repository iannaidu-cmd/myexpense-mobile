import { MXHeader } from "@/components/MXHeader";
import { NoteCard, SectionEyebrow } from "@/components/MXSection";
import { MXTabBar } from "@/components/MXTabBar";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { FREE_USES_SUMMARY } from "@/constants/freeTier";
import { isEnabled } from "@/lib/featureFlags";
import type { EarningType } from "@/lib/roles";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import * as Application from "expo-application";
import { useRouter, type Href } from "expo-router";
import React, { useState } from "react";
import {
  Linking,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SUPPORT_EMAIL = "support@myexpense.co.za";

type Faq = { q: string; a: string; link?: { label: string; route: Href } };

// ─── FAQ data ─────────────────────────────────────────────────────────────────
// Directions match the real tab bar (Home · Track · + · Reports · Me), and each
// answer that sends the user somewhere carries a link straight there.
// isPaid, not isPremium: promo users still get offered Pro.
// Phase 2: employees and employers get answers about their own screens;
// the self-employed (and every live build) get the list below.
function buildFaqs(isPaid: boolean, role: EarningType = "self_employed"): Faq[] {
  const subscriptionRoute: Href = isPaid ? "/subscription-manage" : "/paywall-upgrade?from=help";
  const shared: Faq[] = [
    {
      q: "What is the difference between Free and Pro?",
      a: `${FREE_USES_SUMMARY} Pro removes the limit, so you can scan, log and export as much as you need.`,
      link: { label: isPaid ? "Manage your subscription" : "See Pro", route: subscriptionRoute },
    },
    {
      q: "Is my data safe and POPIA compliant?",
      a: "Yes. Your data is encrypted when it is sent and when it is stored. It is kept on secure Supabase servers in Ireland, in the European Union, which has data protection laws as strong as POPIA. We never sell your data. Our privacy policy has the full details.",
      link: { label: "Read the privacy policy", route: "/privacy" },
    },
    {
      q: "How do I restore my subscription on a new device?",
      a: "Sign in with the same account you used when you subscribed. Then tap Me, then Subscription, and tap Restore purchase.",
      link: { label: "Go to Subscription", route: subscriptionRoute },
    },
  ];
  if (role === "employee") {
    return [
      {
        q: "How do I add my IRP5?",
        a: "Tap the + button at the bottom of the screen, then Add IRP5, and type in the figures from the tax certificate your employer gives you. Your estimate and your tax pack are worked out from it.",
        link: { label: "Add an IRP5", route: "/add-irp5-income" },
      },
      {
        q: "Can I claim travel?",
        a: "Only if your IRP5 shows a travel allowance, or more than half your pay is commission. Answer three quick questions and MyExpense tells you whether you can claim and what to keep.",
        link: { label: "Check if you can claim travel", route: "/travel-check" as Href },
      },
      {
        q: "How do I keep a logbook?",
        a: "Tap the + button, then Add work trip, to start a trip or add one later. Add your car's km reading at the start and end of the tax year too. Your work share of the car's costs comes from these.",
        link: { label: "Open the logbook", route: "/mileage-tracker" },
      },
      {
        q: "What is my tax pack?",
        a: "Under Reports. It sets out your IRP5 income and tax, your travel claim and your deductions for your ITR12. Download it as a PDF or CSV to file on eFiling or send to your accountant.",
        link: { label: "Open Reports", route: "/(tabs)/reports" },
      },
      {
        q: "What can I claim as an employee?",
        a: "Employees can claim only a few things, like travel with an allowance, a home office that passes SARS's tests, retirement savings, medical aid and donations. The deductibility guide explains each one.",
        link: { label: "Open the deductibility guide", route: "/deductibility-guide" },
      },
      {
        q: "I also earn money on the side. What do I do?",
        a: "Tap Me and turn on I also earn on the side. Add that income and its costs, and your SARS dates will include provisional tax.",
        link: { label: "Go to Me", route: "/(tabs)/settings" },
      },
      {
        q: "How do I scan a receipt?",
        a: "Tap the + button, then Scan receipt, and point your camera at the slip. Scan your car costs and the medical costs your scheme didn't pay: they count towards your travel claim and your medical credit.",
        link: { label: "Scan a receipt", route: "/scan-receipt-camera" },
      },
      ...shared,
    ];
  }
  if (role === "employer") {
    return [
      {
        q: "How do I scan a receipt?",
        a: "Tap the + button at the bottom of the screen, then Scan receipt, and point your camera at the slip. MyExpense reads the amount, date and shop for you. You can check and change anything before you save.",
        link: { label: "Scan a receipt", route: "/scan-receipt-camera" },
      },
      {
        q: "Which tax return does my company file?",
        a: "A company files its own return, the ITR14, not the ITR12 that individuals file. A company on turnover tax usually files a TT03 instead, at a SARS office by appointment. To give your accountant the company's costs, go to Reports and export your expenses.",
        link: { label: "Export expenses", route: "/export-expenses" as Href },
      },
      {
        q: "How do I sort an expense for tax?",
        a: "When you add or edit an expense, tap Category and pick the one that fits. Not sure what the business can claim? The deductibility guide for employers explains it.",
        link: { label: "Open the deductibility guide", route: "/deductibility-guide" },
      },
      {
        q: "How do I keep a logbook for company vehicles?",
        a: "Tap Track at the bottom of the screen, add the vehicle and log each work trip. If someone also uses a company car privately, the logbook shows the work km, which lowers the taxable benefit on their IRP5.",
        link: { label: "Open mileage tracking", route: "/mileage-tracker" },
      },
      ...shared,
    ];
  }
  return [
    {
      q: "How do I scan a receipt?",
      a: "Tap the + button at the bottom of the screen, then Scan receipt, and point your camera at the slip. MyExpense reads the amount, date and shop for you. You can check and change anything before you save.",
      link: { label: "Scan a receipt", route: "/scan-receipt-camera" },
    },
    {
      q: "What is the ITR12 export?",
      a: "It is a PDF and CSV summary of the expenses you can claim, grouped the way SARS asks for them. Use it to fill in your tax return on eFiling, or send it to your accountant. Find it under Reports, then Export ITR12.",
      link: { label: "Open the ITR12 export", route: "/itr12-export-setup" },
    },
    {
      q: "How do I sort an expense for tax?",
      a: "When you add or edit an expense, tap Category and pick the one that fits. MyExpense then counts it towards what you can claim and adds it to your ITR12 export. Not sure what counts? The deductibility guide explains it.",
      link: { label: "Open the deductibility guide", route: "/deductibility-guide" },
    },
    {
      q: "What is the difference between Free and Pro?",
      a: `${FREE_USES_SUMMARY} Pro removes the limit, so you can scan, log and export as much as you need.`,
      link: { label: isPaid ? "Manage your subscription" : "See Pro", route: subscriptionRoute },
    },
    {
      q: "How do I track mileage?",
      a: "Tap Track at the bottom of the screen. Add your vehicle, then start a trip. MyExpense records how far you drove, where you went and why. You can also add a trip you didn't track. Add the km on your dashboard at the start and end of the tax year too. Your logbook then shows how much of your driving was for work, and you claim that share of your vehicle costs (fuel, insurance, repairs, licence and finance charges).",
      link: { label: "Open mileage tracking", route: "/mileage-tracker" },
    },
    {
      q: "Is my data safe and POPIA compliant?",
      a: "Yes. Your data is encrypted when it is sent and when it is stored. It is kept on secure Supabase servers in Ireland, in the European Union, which has data protection laws as strong as POPIA. We never sell your data. Our privacy policy has the full details.",
      link: { label: "Read the privacy policy", route: "/privacy" },
    },
    {
      q: "How do I restore my subscription on a new device?",
      a: "Sign in with the same account you used when you subscribed. Then tap Me, then Subscription, and tap Restore purchase.",
      link: { label: "Go to Subscription", route: subscriptionRoute },
    },
  ];
}

// ─── Card wrapper (white list card, as on Vehicles / Mileage history) ─────────
function ListCard({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: colour.bgCard,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colour.border,
        overflow: "hidden",
        marginBottom: space.xl,
      }}
    >
      {children}
    </View>
  );
}

// ─── FAQ accordion item ───────────────────────────────────────────────────────
function FaqItem({ faq, isLast }: { faq: Faq; isLast: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <View
      style={{
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: colour.borderLight,
      }}
    >
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: space.lg,
          paddingVertical: space.md,
          gap: space.sm,
        }}
      >
        <Text style={{ ...typography.itemTitle, color: colour.text, flex: 1 }}>{faq.q}</Text>
        <IconSymbol
          name={open ? "chevron.up" : "chevron.down"}
          size={16}
          color={colour.textSub}
        />
      </TouchableOpacity>
      {open ? (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm }}>
          <Text style={{ ...typography.mSub, color: colour.textSub, lineHeight: 19 }}>{faq.a}</Text>
          {faq.link ? (
            <TouchableOpacity
              onPress={() => router.push(faq.link!.route)}
              activeOpacity={0.7}
              accessibilityRole="link"
              style={{
                alignSelf: "flex-start",
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.pill,
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
              }}
            >
              <Text style={{ ...typography.chipText, color: colour.text }}>
                {faq.link.label} ›
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// ─── Link row ─────────────────────────────────────────────────────────────────
function LinkRow({
  icon,
  label,
  sub,
  onPress,
  isLast = false,
}: {
  icon: string;
  label: string;
  sub: string;
  onPress: () => void;
  isLast?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="link"
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: colour.borderLight,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius.sm,
          backgroundColor: "transparent",
          alignItems: "center",
          justifyContent: "center",
          marginRight: space.md,
        }}
      >
        <IconSymbol name={icon as any} size={20} color={colour.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ ...typography.itemTitle, color: colour.text }}>{label}</Text>
        <Text style={{ ...typography.itemSub, color: colour.textSub, marginTop: 3 }}>{sub}</Text>
      </View>
      <IconSymbol name="chevron.right" size={16} color={colour.textSub} />
    </TouchableOpacity>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────
export default function HelpSupportScreen() {
  const router = useRouter();
  // Company Pro (Growth owner, anyone on Plus) has nothing to buy either.
  const isPaid = useAuthStore((s) => s.hasPaidSubscription || s.isDevUser || s.hasCompanyPro);
  const earningType = useAuthStore((s) => s.earningType);
  const role: EarningType = !isEnabled("phase2_roles")
    ? "self_employed"
    : earningType === "employee" && !isEnabled("phase2_employee")
      ? "self_employed"
      : earningType;
  const faqs = buildFaqs(isPaid, role);
  const version = Application.nativeApplicationVersion;
  const build = Application.nativeBuildVersion;

  const handleEmail = () => {
    const subject = encodeURIComponent("MyExpense support request");
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}`).catch(() =>
      showNotice({
        title: "We couldn't open your email app",
        message: `Please email us at ${SUPPORT_EMAIL}`,
        tone: "info",
        icon: "envelope.fill",
      }),
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Help & support" subtitle="Answers and ways to reach us" showBack />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Contact us */}
        <SectionEyebrow>Contact us</SectionEyebrow>
        <ListCard>
          <LinkRow
            icon="envelope.fill"
            label="Email support"
            sub={SUPPORT_EMAIL}
            onPress={handleEmail}
            isLast
          />
        </ListCard>

        {/* FAQs */}
        <SectionEyebrow>Common questions</SectionEyebrow>
        <ListCard>
          {faqs.map((faq, i) => (
            <FaqItem key={faq.q} faq={faq} isLast={i === faqs.length - 1} />
          ))}
        </ListCard>

        {/* Legal */}
        <SectionEyebrow>Legal</SectionEyebrow>
        <ListCard>
          <LinkRow
            icon="shield.fill"
            label="Privacy policy"
            sub="How we handle your data"
            onPress={() => router.push("/privacy")}
          />
          <LinkRow
            icon="doc.text.fill"
            label="Terms of service"
            sub="App terms and conditions"
            onPress={() => router.push("/terms")}
            isLast
          />
        </ListCard>

        <NoteCard
          icon="lock.shield.fill"
          title="Your data is protected"
          body="We follow POPIA, encrypt your data and never sell it."
        />

        {/* App version */}
        <Text
          style={{
            ...typography.hintText,
            color: colour.textHint,
            textAlign: "center",
            marginTop: space.sm,
          }}
        >
          MyExpense{version ? ` · Version ${version}${build ? ` (${build})` : ""}` : ""}
        </Text>
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
