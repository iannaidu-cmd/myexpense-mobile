import { InfoBanner } from "@/components/InfoBanner";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { employeeGuide, employerGuide, type RoleGuideEntry } from "@/lib/deductibilityGuide";
import { isEnabled } from "@/lib/featureFlags";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space, typography } from "@/tokens";
import React, { useState } from "react";
import {
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface GuideEntry {
  icon: string;
  iconBg: string;
  iconColor: string;
  category: string;
  section: string;
  itr12Field: string;  // exact field name from ITR12 Local Business Expenditure section (Pg 11-12)
  deductPct: string;
  condition: string;
  docs: string;
}

const GUIDE: GuideEntry[] = [
  {
    icon: "car.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Travel & Vehicle",
    section: "S11(a)",
    itr12Field: "Travel Costs – Local",
    deductPct: "Work share",
    condition: "The work share of your real vehicle costs, from your logbook. Driving between home and work doesn't count.",
    docs: "Logbook (trips and km readings), plus fuel, insurance and repair receipts",
  },
  {
    icon: "house.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Home Office",
    section: "S11(a)",
    itr12Field: "Electricity / Rates and Taxes",
    deductPct: "Floor ratio",
    condition:
      "Dedicated workspace used regularly and exclusively for business. General costs (electricity, rates and taxes) are claimed proportionally: office m² ÷ total floor m². Repairs go under Repairs / Maintenance.",
    docs: "Floor plan or measurements, utility bills, lease or title deed",
  },
  {
    icon: "building.columns.fill",
    iconBg: "transparent",
    iconColor: colour.primary,
    category: "Home Office bond interest",
    section: "S11(a)",
    itr12Field: "—",
    deductPct: "Not claimable",
    condition:
      "SARS stopped allowing interest on a home bond from the 2023 tax year, even if you work from home. If you own your home, claim your office's share of rates, electricity and repairs instead.",
    docs: "Rates, electricity and repair invoices, plus your floor plan or room measurements",
  },
  {
    icon: "key.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Home Office rent",
    section: "S11(a)",
    itr12Field: "Rental Paid",
    deductPct: "Floor ratio",
    condition:
      "Renters may deduct the proportional rental cost attributable to the home office. Formula: (Office m² ÷ Total floor m²) × Annual rent paid. The workspace must be used exclusively and regularly for trade.",
    docs: "Lease agreement, monthly rental invoices or bank statements, floor plan or room measurements",
  },
  {
    icon: "wrench.fill",
    iconBg: colour.surface2,
    iconColor: colour.textSub,
    category: "Equipment & Tools",
    section: "S11(e)",
    itr12Field: "Depreciation",
    deductPct: "Wear & Tear",
    condition: "Business use assets. Depreciation schedule applies.",
    docs: "Purchase invoice, asset register",
  },
  {
    icon: "laptopcomputer",
    iconBg: "transparent",
    iconColor: colour.accentDeep,
    category: "Software & Subscr.",
    section: "S11(a)",
    itr12Field: "Other",
    deductPct: "100%",
    condition: "Business-use software and services only.",
    docs: "Invoices or statements",
  },
  {
    icon: "fork.knife",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Meals & Entertain.",
    section: "S11(a)",
    itr12Field: "Entertainment",
    deductPct: "100%",
    condition: "Business meals and entertainment only. Note who you met and why. You can't claim back the VAT.",
    docs: "Receipt with attendees and purpose noted",
  },
  {
    icon: "doc.text.fill",
    iconBg: "transparent",
    iconColor: colour.accentDeep,
    category: "Professional Fees",
    section: "S11(a)",
    itr12Field: "Accounting Fees / Legal Costs / Consulting Fees Paid",
    deductPct: "100%",
    condition: "Pick the type when you add it: accountant or bookkeeper goes in Accounting Fees, lawyer in Legal Costs, anyone else in Consulting Fees Paid. Legal fees for buying a property, vehicle or business can't be claimed.",
    docs: "Tax invoice from registered practitioner",
  },
  {
    icon: "bolt.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Utilities",
    section: "S11(a)",
    itr12Field: "Electricity / Rates and Taxes",
    deductPct: "Office ratio",
    condition: "Proportional to home office floor area.",
    docs: "Municipal bill, floor plan calculation",
  },
  {
    icon: "megaphone.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Marketing & Adverts",
    section: "S11(a)",
    itr12Field: "Other",
    deductPct: "100%",
    condition: "Direct business promotion expenses.",
    docs: "Invoice, proof of business purpose",
  },
  {
    icon: "creditcard.fill",
    iconBg: colour.surface2,
    iconColor: colour.textSub,
    category: "Bank Charges",
    section: "S11(a)",
    itr12Field: "Bank Charges",
    deductPct: "100%",
    condition: "Business account charges only.",
    docs: "Bank statement",
  },
  {
    icon: "phone.fill",
    iconBg: "transparent",
    iconColor: colour.primary,
    category: "Communication",
    section: "S11(a)",
    itr12Field: "Telephone",
    deductPct: "Business %",
    condition: "Business % of phone/internet costs.",
    docs: "Invoice, call log or allocation method",
  },
  {
    icon: "graduationcap.fill",
    iconBg: "transparent",
    iconColor: colour.text,
    category: "Training & CPD",
    section: "S11(a)",
    itr12Field: "Other",
    deductPct: "100%",
    condition: "Job-related training and professional development.",
    docs: "Invoice, certificate of attendance",
  },
  {
    icon: "person.fill",
    iconBg: colour.surface2,
    iconColor: colour.textSub,
    category: "Personal Expenses",
    section: "Not allowed",
    itr12Field: "—",
    deductPct: "0%",
    condition: "Personal expenses may not be claimed.",
    docs: "N/A",
  },
];

// What a card shows: the self-employed guide above, or a role's guide from
// lib/deductibilityGuide.ts (Phase 2).
type CardEntry = RoleGuideEntry & { iconColor: string };

const SELF_EMPLOYED: CardEntry[] = GUIDE.map((e) => ({
  icon: e.icon,
  iconColor: e.iconColor,
  category: e.category,
  // Plain language: the eFiling field only, no section numbers.
  sub: e.itr12Field === "—" ? "Can't be claimed" : `eFiling: ${e.itr12Field}`,
  deductPct: e.deductPct,
  condition: e.condition,
  docs: e.docs,
}));

const withColour = (entries: RoleGuideEntry[]): CardEntry[] =>
  entries.map((e) => ({ ...e, iconColor: e.deductPct === "0%" ? colour.textSub : colour.text }));

function getDeductBadge(pct: string) {
  if (pct === "0%") return { bg: colour.dangerBg, text: colour.danger };
  if (pct === "100%") return { bg: colour.brandTeal, text: colour.text };
  return { bg: colour.warning + "38", text: colour.text };
}

function GuideCard({
  entry,
  expanded,
  onToggle,
}: {
  entry: CardEntry;
  expanded: boolean;
  onToggle: () => void;
}) {
  const badge = getDeductBadge(entry.deductPct);
  return (
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={0.7}
      style={{
        backgroundColor: colour.white,
        borderBottomWidth: 1,
        borderBottomColor: colour.borderLight,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: space.md,
          paddingVertical: 14,
        }}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: radius.md,
            backgroundColor: "transparent",
            alignItems: "center",
            justifyContent: "center",
            marginRight: space.md,
            flexShrink: 0,
          }}
        >
          <IconSymbol name={entry.icon as any} size={16} color={entry.iconColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: colour.text }}>
            {entry.category}
          </Text>
          <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 2 }}>
            {entry.sub}
          </Text>
        </View>
        <View
          style={{
            backgroundColor: badge.bg,
            borderRadius: radius.pill,
            paddingHorizontal: 8,
            paddingVertical: 3,
            marginRight: space.sm,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: "700",
              color: badge.text,
            }}
          >
            {entry.deductPct}
          </Text>
        </View>
        <IconSymbol
          name={expanded ? "chevron.down" : "chevron.right"}
          size={14}
          color={colour.textSub}
        />
      </View>

      {expanded && (
        <View
          style={{
            paddingHorizontal: space.md,
            paddingBottom: space.md,
            backgroundColor: colour.white,
            borderTopWidth: 1,
            borderTopColor: colour.borderLight,
          }}
        >
          <View style={{ marginBottom: space.sm, marginTop: space.sm }}>
            <Text
              style={{
                ...typography.labelS,
                color: colour.textSub,
                letterSpacing: 0.5,
                fontWeight: "700",
                marginBottom: 4,
              }}
            >
              CONDITION
            </Text>
            <Text style={{ fontSize: 13, color: colour.text, lineHeight: 19 }}>
              {entry.condition}
            </Text>
          </View>
          <View>
            <Text
              style={{
                ...typography.labelS,
                color: colour.textSub,
                letterSpacing: 0.5,
                fontWeight: "700",
                marginBottom: 4,
              }}
            >
              REQUIRED DOCUMENTATION
            </Text>
            <Text style={{ fontSize: 13, color: colour.text, lineHeight: 19 }}>
              {entry.docs}
            </Text>
          </View>
          <Text style={{ fontSize: 11, color: colour.textHint, marginTop: 8 }}>
            Retain all supporting documents for 5 years (SARS requirement).
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export default function DeductibilityGuideScreen() {
  // Phase 2: each group sees only what applies to them. Live builds keep the
  // self-employed guide for everyone, as before.
  const hasSideIncome = useAuthStore((s) => s.hasSideIncome);
  const { activeTaxYear } = useExpenseStore();
  const phase2 = isEnabled("phase2_roles");
  const side = useSideRole();
  const role = phase2 ? side : "self_employed";
  const entries: CardEntry[] =
    role === "employee"
      ? withColour(employeeGuide(activeTaxYear, isEnabled("phase2_employee") && hasSideIncome))
      : role === "employer"
        ? withColour(employerGuide())
        : SELF_EMPLOYED;
  const audience =
    role === "employee" ? "For employees" : role === "employer" ? "For employers" : "For the self-employed";
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState<"All" | "Deductible" | "Not Deductible">("All");

  const filtered = entries.filter((e) => {
    const matchSearch =
      e.category.toLowerCase().includes(search.toLowerCase()) ||
      e.sub.toLowerCase().includes(search.toLowerCase()) ||
      e.condition.toLowerCase().includes(search.toLowerCase());
    const matchFilter =
      filter === "All"
        ? true
        : filter === "Deductible"
        ? e.deductPct !== "0%"
        : e.deductPct === "0%";
    return matchSearch && matchFilter;
  });

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <MXHeader title="Deductibility guide" subtitle={phase2 ? audience : undefined} showBack />

      {/* Search bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: colour.white,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colour.borderLight,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          marginHorizontal: space.lg,
          marginBottom: space.sm,
        }}
      >
        <IconSymbol name="magnifyingglass" size={15} color={colour.textSub} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search categories…"
          placeholderTextColor={colour.textHint}
          style={{
            flex: 1,
            color: colour.text,
            fontSize: 14,
            marginLeft: space.sm,
            paddingVertical: 0,
          }}
        />
      </View>

      {/* Filter pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.xs, gap: space.xs }}
      >
        {(["All", "Deductible", "Not Deductible"] as const).map((f) => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={{
              paddingHorizontal: space.md,
              paddingVertical: 6,
              borderRadius: radius.pill,
              backgroundColor: filter === f ? colour.noir : colour.white,
              borderWidth: 1,
              borderColor: filter === f ? colour.noir : colour.borderLight,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: filter === f ? colour.onNoir : colour.textSub,
              }}
            >
              {f}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {/* SARS disclaimer */}
        <InfoBanner
          icon="info.circle.fill"
          body="Based on SARS Income Tax Act provisions. Always confirm deductibility with a registered tax practitioner. Rules may change annually."
          style={{ marginHorizontal: space.lg, marginVertical: space.sm }}
        />

        {/* Guide list */}
        <View
          style={{
            marginHorizontal: space.lg,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colour.borderLight,
            overflow: "hidden",
            marginBottom: space.xl,
          }}
        >
          {filtered.length > 0 ? (
            filtered.map((entry) => (
              <GuideCard
                key={entry.category}
                entry={entry}
                expanded={expanded === entry.category}
                onToggle={() =>
                  setExpanded(expanded === entry.category ? null : entry.category)
                }
              />
            ))
          ) : (
            <View
              style={{
                padding: space.xl,
                alignItems: "center",
                backgroundColor: colour.white,
              }}
            >
              <IconSymbol name="magnifyingglass" size={32} color={colour.textSub} />
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.md }}>
                No categories match "{search}"
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      <MXTabBar />
    </SafeAreaView>
  );
}
