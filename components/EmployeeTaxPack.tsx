// Phase 2, B8: Your tax pack. The Reports tab for an employee
// (phase2_employee builds), in the freelancer Reports layout: work travel by
// month, the travel claim, retirement and medical figures, the estimate, then
// the reports, each opening its screen. "Tax return pack" shares it as a PDF
// (with the travel logbook) or a CSV.
import { Card, PrimaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import {
  FigureRow, OverviewCard, PeriodTabs, ReportList, TaxStrip, YearPill,
  last12Months, usePeriodSlice, type ReportRow,
} from "@/components/ReportsUi";
import { expenseService } from "@/services/expenseService";
import { mileageService, type MileageTrip } from "@/services/mileageService";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { estimateLabel, packIsEmpty, percent, type EmployeeTaxPack as Pack } from "@/lib/employeeTaxPack";
import { daysUntil, lastDayOfFeb, sarsDatesFor } from "@/lib/sarsDates";
import {
  loadEmployeeTaxPack,
  shareEmployeeTaxPackCSV,
  shareEmployeeTaxPackPDF,
} from "@/services/employeeTaxPackService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Format = "pdf" | "csv";

export function EmployeeTaxPack() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const hasSideIncome = useAuthStore((s) => s.hasSideIncome);
  const { activeTaxYear } = useExpenseStore();
  const [pack, setPack] = useState<Pack | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [format, setFormat] = useState<Format>("pdf");
  const [sharing, setSharing] = useState(false);
  const [trips, setTrips] = useState<MileageTrip[]>([]);
  const [receipts, setReceipts] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setFailed(false);
    try {
      const [pk, tr, ex] = await Promise.all([
        loadEmployeeTaxPack(user.id, activeTaxYear),
        mileageService.getTrips(user.id, activeTaxYear).catch(() => [] as MileageTrip[]),
        expenseService.getExpenses(user.id, activeTaxYear).catch(() => []),
      ]);
      setPack(pk);
      setTrips(tr);
      setReceipts(ex.filter((e) => !!e.receipt_url).length);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, activeTaxYear]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const download = async () => {
    if (!user || !pack) return;
    setSharing(true);
    try {
      if (format === "pdf") await shareEmployeeTaxPackPDF(user.id, pack);
      else await shareEmployeeTaxPackCSV(pack);
      setSheet(false);
    } catch {
      showNotice({ title: "Couldn't make your tax pack", message: "Please try again." });
    } finally {
      setSharing(false);
    }
  };

  const d = pack?.deductions;
  const retirement = d ? d.retirementFromWork + d.ownRA : 0;
  const t = pack?.travel ?? null;
  // The next date on the SARS dates screen, for the same person.
  const nextDate = sarsDatesFor({ earningType: "employee", hasSideIncome })[0] ?? null;
  const daysLabel = (n: number) => (n === 0 ? "Today" : n === 1 ? "1 day" : `${n} days`);
  const hasTrips = trips.length > 0;
  const yearKm = trips.reduce((s, x) => s + Number(x.distance_km), 0);
  const months = last12Months((m) => ({
    income: trips.filter((x) => x.trip_date.startsWith(m)).reduce((s, x) => s + Number(x.distance_km), 0),
    expense: 0,
  }));
  const p = usePeriodSlice(months, activeTaxYear);
  const pKm = p.slice.reduce((s, m) => s + m.income, 0);
  const yearEndDays = daysUntil(lastDayOfFeb(parseInt(activeTaxYear.split("/")[0], 10) + 1));
  const go = (route: string) => () => router.push(route as any);

  const rows: ReportRow[] = [];
  if (pack) {
    rows.push({
      icon: "doc.text.fill", tone: "primary", title: "Tax return pack",
      sub: "ITR12 worksheet, PDF or spreadsheet",
      // The pack is built around the IRP5, so it downloads once there is one.
      aside: pack.irp5s.length > 0 ? "Ready" : "Add IRP5",
      asideTone: pack.irp5s.length > 0 ? "good" : "due",
      onPress: pack.irp5s.length > 0 ? () => setSheet(true) : go("/add-irp5-income"),
    });
    if (t) {
      rows.push(
        { icon: "car.fill", tone: "teal", title: "Travel logbook", sub: "Your work trips", onPress: go("/mileage-history") },
        { icon: "dollarsign.circle.fill", tone: "gold", title: "Travel claim", sub: "Actual costs × your work share", aside: rand(t.claim), onPress: go("/travel-claim") },
      );
    }
    rows.push({
      icon: "doc.fill", tone: "primary", title: "IRP5s",
      sub: pack.irp5s.length > 0
        ? `${pack.irp5s.length} from ${[...new Set(pack.irp5s.map((r) => r.employer))].join(", ")}`
        : "Add the one from your employer",
      onPress: go(pack.irp5s.length > 0 ? "/my-irp5s" : "/add-irp5-income"),
    });
    rows.push({ icon: "checkmark", tone: "teal", title: "Deductions", sub: "Retirement, medical, home office and more", onPress: go("/deductions") });
    if (pack.sideIncome) {
      rows.push({ icon: "briefcase.fill", tone: "gold", title: "Side income", sub: `Expenses ${rand(pack.sideIncome.expenses)}`, aside: rand(pack.sideIncome.income), onPress: go("/income-history") });
    }
    if (nextDate) {
      rows.push({ icon: "calendar", tone: "primary", title: "SARS dates", sub: nextDate.title, aside: nextDate.date ? daysLabel(daysUntil(nextDate.date)) : "To be confirmed", asideTone: "muted", onPress: go("/sars-dates") });
    }
    rows.push({ icon: "doc.zipper", tone: "teal", title: "Receipt photos", sub: "Download them all", onPress: go("/export-receipts") });
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title="Reports"
        subtitle={pack?.name ? `${pack.name} · Employee` : "Employee"}
        right={<YearPill taxYear={activeTaxYear} onPress={() => router.push("/tax-year-selector" as any)} />}
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={colour.primary}
            colors={[colour.primary]}
          />
        }
      >
        {loading ? (
          <ActivityIndicator color={colour.primary} style={{ marginTop: 60 }} />
        ) : failed || !pack ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Couldn&apos;t load your tax pack</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
              Please check your internet connection and pull down to try again.
            </Text>
          </Card>
        ) : packIsEmpty(pack) ? (
          <Card>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colour.text }}>Nothing to show yet</Text>
            <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, marginBottom: 14, lineHeight: 20 }}>
              Add your IRP5 first. Your tax pack builds from it, with your trips and what you can claim.
            </Text>
            <PrimaryButton label="Add my IRP5" onPress={() => router.push("/add-irp5-income" as any)} />
          </Card>
        ) : (
          <>
            {hasTrips && (
              <>
                <OverviewCard
                  title={p.title}
                  value={`${Math.round(pKm).toLocaleString("en-ZA")} km`}
                  sub={`Work travel · ${p.range}`}
                  legend={[{ colour: colour.primary, label: "Work km" }]}
                  data={p.chart}
                  fmt={(n) => `${Math.round(n).toLocaleString("en-ZA")} km`}
                />
                <PeriodTabs value={p.period} onChange={p.setPeriod} />
              </>
            )}
            <FigureRow
              cards={[
                t
                  ? { label: "Travel", value: rand(t.claim), note: t.workShare != null ? `${percent(t.workShare)} work use` : "Add odometer", noteTone: t.workShare != null ? "good" : "due", onPress: () => router.push("/travel-claim" as any) }
                  : { label: "Salary", value: rand(pack.totalPay), note: "From your IRP5s", noteTone: "muted", onPress: () => router.push("/my-irp5s" as any) },
                { label: "Retirement", value: rand(retirement), note: "Less income", noteTone: "good", onPress: () => router.push("/deductions" as any) },
                { label: "Medical", value: rand(d?.medicalCredit ?? 0), note: "Less tax", noteTone: "good", onPress: () => router.push("/deductions" as any) },
              ]}
            />
            <TaxStrip
              kicker={`${pack.estimate != null ? estimateLabel(pack.estimate) : "Your tax position"} · ${activeTaxYear}`}
              amount={pack.estimate != null ? rand(Math.abs(pack.estimate)) : "See your estimate"}
              note={pack.estimate != null
                ? `Estimate · ${yearEndDays > 0 ? `${yearEndDays} days to the end of the tax year` : "tax year ended"}`
                : "Tap to fill in your tax details"}
              badges={[
                { value: String(receipts), label: "Receipts" },
                ...(hasTrips ? [{ value: `${Math.round(yearKm).toLocaleString("en-ZA")} km`, label: "Work travel" }] : []),
              ]}
              onPress={() => router.push((pack.estimate != null ? "/tax-liability-summary" : "/tax-liability-inputs") as any)}
            />
            <ReportList rows={rows} />
            <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19 }}>
              Keep your logbook and proof of costs for five years.
            </Text>
          </>
        )}
      </ScrollView>

      {/* Download sheet */}
      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} onPress={() => !sharing && setSheet(false)} />
        <View style={{ backgroundColor: colour.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.lg, paddingBottom: 36 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: colour.text }}>Download your tax pack</Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, marginBottom: 14 }}>
            Tax year {activeTaxYear}{t ? " · includes your travel logbook" : ""}
          </Text>
          {([
            ["pdf", "PDF", "Set out like your ITR12, with the IRP5 codes"],
            ["csv", "CSV (spreadsheet)", "The same labels and codes, for Excel or Google Sheets"],
          ] as const).map(([value, title, sub]) => {
            const on = format === value;
            return (
              <TouchableOpacity
                key={value}
                onPress={() => setFormat(value)}
                activeOpacity={0.85}
                style={{
                  flexDirection: "row", alignItems: "center", gap: 12,
                  borderWidth: on ? 2 : 1, borderColor: on ? colour.primary : colour.borderLight,
                  borderRadius: radius.lg, padding: 14, marginBottom: 10,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{title}</Text>
                  <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{sub}</Text>
                </View>
                {on && <IconSymbol name="checkmark" size={16} color={colour.primary} />}
              </TouchableOpacity>
            );
          })}
          <View style={{ marginTop: 6 }}>
            {sharing ? (
              <ActivityIndicator color={colour.primary} style={{ height: 52 }} />
            ) : (
              <PrimaryButton label={format === "pdf" ? "Download PDF" : "Download CSV"} onPress={download} />
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
