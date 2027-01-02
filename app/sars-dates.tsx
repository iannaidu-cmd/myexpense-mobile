// ─── Your SARS dates (Phase 2, F14 self-employed and B9 employees) ────────────
// Only the dates that apply to this person, from lib/sarsDates.ts. The next
// one is the dark blue card; the rest have date boxes coloured by type:
// payments purple, returns and top-ups gold, year end teal.
// "Remind me 7 days before" is the existing SARS deadlines notification
// preference: it schedules a push reminder for each date and shows the next
// date on Home.
// Opens from Me > Notifications and the Home "Next SARS date" card.
//
// With a company open (Phase 2, part 5: C15) it lists that company's dates
// instead: provisional tax (TT02 payments and the TT03 return instead of the
// IRP6 and ITR14 when on turnover tax), ITR14, payroll returns when it has staff, VAT
// when registered, and dividends tax still to pay. Rows open their screen.
// ─────────────────────────────────────────────────────────────────────────────

import { MXBackHeader } from "@/components/MXBackHeader";
import { daysLeftLabel } from "@/components/NextSarsDateCard";
import { EARNING_CHOICES, effectiveEarningType } from "@/lib/roles";
import {
  daysUntil,
  fmtShortDate,
  SARS_DATES_CHECKED,
  SARS_DATES_SOURCE,
  companySarsDatesFor,
  sarsDatesFor,
  type CompanyDatesInput,
  type SarsDate,
  type SarsDateKind,
} from "@/lib/sarsDates";
import {
  cancelSARSDeadlineReminders,
  getNotificationPrefs,
  saveNotificationPrefs,
  scheduleSARSDeadlineReminders,
  scheduleSarsDateReminders,
} from "@/services/notificationService";
import { isEnabled } from "@/lib/featureFlags";
import { profileService } from "@/services/profileService";
import { payrollService } from "@/services/payrollService";
import { useAuthStore } from "@/stores/authStore";
import { yearEndLabel } from "@/lib/companyYear";
import { companyDatesInput, companyDatesInputNow } from "@/services/companyDatesService";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StatusBar, Switch, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const COMING_UP_DAYS = 90;

const BOX: Record<SarsDateKind, { bg: string; fg: string }> = {
  payment: { bg: colour.primary50, fg: colour.primary },
  return: { bg: colour.warningBg, fg: colour.gold },
  topup: { bg: colour.warningBg, fg: colour.gold },
  year_end: { bg: colour.tealSoft, fg: colour.brandTeal },
};

function DateBox({ date, bg, monthColour }: { date: Date | null; bg: string; monthColour: string }) {
  return (
    <View
      style={{
        width: 46,
        height: 50,
        borderRadius: 12,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {date ? (
        <>
          <Text style={{ fontSize: 10, fontWeight: "700", letterSpacing: 0.6, color: monthColour }}>
            {date.toLocaleDateString("en-ZA", { month: "short" }).toUpperCase()}
          </Text>
          <Text style={{ fontSize: 20, fontWeight: "800", color: colour.text, marginTop: -1 }}>{date.getDate()}</Text>
        </>
      ) : (
        <Text style={{ fontSize: 11, fontWeight: "800", color: monthColour }}>TBC</Text>
      )}
    </View>
  );
}

/** The screen a company date opens (C15). */
function companyRoute(id: string): string | null {
  if (id.startsWith("co-irp6-")) return "/company-provisional-tax";
  if (id.startsWith("co-tt03-")) return "/turnover-tax-return";
  if (id.startsWith("co-itr14-")) return "/itr14-pack";
  if (id.startsWith("co-vat-")) return "/vat-summary";
  if (id.startsWith("co-dwt-")) return "/dividends";
  if (id.startsWith("co-emp201-")) {
    const [, , y, m] = id.split("-");
    return `/payroll?month=${y}-${m.padStart(2, "0")}`;
  }
  if (id.startsWith("co-emp501-")) return "/payroll?tab=year-end";
  return null;
}

function DateRow({ item, isNext, onPress }: { item: SarsDate; isNext: boolean; onPress?: () => void }) {
  const days = item.date ? daysUntil(item.date) : null;
  const box = BOX[item.kind];
  return (
    <TouchableOpacity
      disabled={!onPress}
      onPress={onPress}
      activeOpacity={0.85}
      accessible
      accessibilityLabel={`${item.title}, ${item.date ? fmtShortDate(item.date) : "to be confirmed"}. ${item.detail}${item.note ? ` ${item.note}` : ""}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 14,
        borderRadius: radius.lg,
        marginBottom: 10,
        backgroundColor: isNext ? colour.sarsNextBg : colour.white,
        borderWidth: isNext ? 0 : 1,
        borderColor: colour.borderLight,
      }}
    >
      <DateBox date={item.date} bg={isNext ? colour.white : box.bg} monthColour={isNext ? colour.primary : box.fg} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: isNext ? colour.onNoir : colour.text, letterSpacing: -0.2 }}>
          {item.title}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 17, color: isNext ? colour.primary200 : colour.textSub, marginTop: 2 }}>
          {item.detail}
        </Text>
        {!!item.note && (
          <Text style={{ fontSize: 12.5, lineHeight: 17, color: isNext ? colour.primary200 : colour.textSub, marginTop: 4 }}>
            {item.note}
          </Text>
        )}
      </View>
      {days !== null && (
        <Text style={{ fontSize: 12, fontWeight: "700", color: isNext ? colour.gold : colour.textSub }}>
          {daysLeftLabel(days)}
        </Text>
      )}
    </TouchableOpacity>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.textSub, marginTop: 6, marginBottom: 10, marginLeft: 2 }}>
      {children}
    </Text>
  );
}

export default function SarsDatesScreen() {
  const { user, earningType, hasSideIncome } = useAuthStore();
  const role = effectiveEarningType(earningType);
  const side = useSideRole();
  const [fullName, setFullName] = useState("");
  // F3: a tax year on turnover tax shows the TT02 payments instead of IRP6.
  const [ttRegisteredOn, setTtRegisteredOn] = useState<string | null>(null);
  // A sole proprietor's own payroll dates (EMP201, EMP501).
  const [payroll, setPayroll] = useState<{ done: string[] } | null>(null);
  // A VAT-registered person's VAT201 dates.
  const [vatCategory, setVatCategory] = useState<"A" | "B" | null>(null);
  const [remind, setRemind] = useState(true);

  const router = useRouter();
  const openCompany = useActiveCompany();
  const company = role === "employer" ? openCompany : null;
  // The same input as company Home (services/companyDatesService.ts).
  const [coInput, setCoInput] = useState<CompanyDatesInput | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!company) return;
      let live = true;
      companyDatesInput(company)
        .then((i) => live && setCoInput(i))
        .catch(() => {});
      return () => { live = false; };
    }, [company]),
  );

  const dates = useMemo(
    () =>
      company
        ? companySarsDatesFor(coInput ?? companyDatesInputNow(company))
        : sarsDatesFor({ earningType: side, hasSideIncome, turnoverTaxRegisteredOn: ttRegisteredOn, payroll, vatCategory }),
    [company, coInput, side, hasSideIncome, ttRegisteredOn, payroll, vatCategory],
  );
  const open = (d: SarsDate) => {
    const route = company || d.id.startsWith("co-emp") ? companyRoute(d.id) : d.id.startsWith("tt02-") || d.id.startsWith("tt03-") ? "/turnover-tax-summary" : d.id.startsWith("vat-") ? "/vat-summary" : null;
    return route ? () => router.push(route as any) : undefined;
  };

  useEffect(() => {
    getNotificationPrefs().then((p) => setRemind(p.sarsDeadlines));
    if (user)
      profileService
        .getProfile(user.id)
        .then((p) => {
          setFullName(p?.full_name ?? "");
          setTtRegisteredOn(isEnabled("phase2_breaks") ? (p?.turnover_tax_registered_on ?? null) : null);
          setVatCategory(isEnabled("phase2_breaks") && p?.vat_registered ? (p.vat_category ?? null) : null);
          if (isEnabled("phase2_breaks") && side === "self_employed")
            payrollService.personPayrollDates(user.id).then(setPayroll).catch(() => setPayroll(null));
        })
        .catch(() => {});
  }, [user, side]);

  const toggleRemind = async (value: boolean) => {
    setRemind(value);
    const prefs = await getNotificationPrefs();
    await saveNotificationPrefs({ ...prefs, sarsDeadlines: value });
    try {
      if (value) {
        await scheduleSARSDeadlineReminders();
        await scheduleSarsDateReminders(dates);
      } else {
        await cancelSARSDeadlineReminders();
      }
    } catch (e) {
      console.warn("SARS reminders not updated:", e);
    }
  };

  const now = new Date();
  const comingUp = dates.filter((d) => d.date && daysUntil(d.date, now) <= COMING_UP_DAYS);
  const later = dates.filter((d) => !comingUp.includes(d));
  const laterYears = new Set(later.filter((d) => d.date).map((d) => d.date!.getFullYear()));
  const laterTitle = laterYears.size === 1 ? `Later in ${[...laterYears][0]}` : "Later";
  const nextId = dates.find((d) => d.date)?.id;

  const subtitle = company
    ? `${company.name} · ${yearEndLabel(company.year_end_month)}`
    : [fullName, EARNING_CHOICES[role].label].filter(Boolean).join(" · ");

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXBackHeader title={company ? "SARS dates" : "Your SARS dates"} subtitle={subtitle} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space["5xl"] }} showsVerticalScrollIndicator={false}>
        {comingUp.length > 0 && <SectionTitle>Coming up</SectionTitle>}
        {comingUp.map((d) => (
          <DateRow key={d.id} item={d} isNext={d.id === nextId} onPress={open(d)} />
        ))}

        {later.length > 0 && <SectionTitle>{laterTitle}</SectionTitle>}
        {later.map((d) => (
          <DateRow key={d.id} item={d} isNext={d.id === nextId} onPress={open(d)} />
        ))}

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            backgroundColor: colour.white,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colour.borderLight,
            padding: 14,
            marginTop: 4,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Remind me 7 days before</Text>
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>On your phone and on Home</Text>
          </View>
          <Switch
            value={remind}
            onValueChange={toggleRemind}
            trackColor={{ false: colour.border, true: colour.primary }}
            thumbColor={colour.white}
            accessibilityLabel="Remind me 7 days before"
          />
        </View>

        <Text style={{ fontSize: 12.5, lineHeight: 18, color: colour.textSub, marginTop: space.lg }}>
          From the {company ? "SARS tax calendar, PAYE, VAT and provisional tax pages" : SARS_DATES_SOURCE}, checked {SARS_DATES_CHECKED}. A date on a weekend or public holiday moves to
          the business day before it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
