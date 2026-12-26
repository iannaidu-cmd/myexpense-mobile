// Phase 2, B8: Your tax pack. The Reports tab for an employee
// (phase2_employee builds), laid out as the prototype: the Home hero in the
// employee colours (estimate, salary, PAYE), then the tax return, what lowers
// the tax and the records, each opening its screen. "Tax return pack" shares
// it as a PDF (with the travel logbook) or a CSV.
import { Card, PrimaryButton, rand } from "@/components/EmployeeUi";
import { HomeTile } from "@/components/HomeTile";
import { ReportsHeader, ReportsHero, ReportsSection } from "@/components/ReportsUi";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { estimateLabel, packIsEmpty, type EmployeeTaxPack as Pack } from "@/lib/employeeTaxPack";
import { heroPaletteFor } from "@/lib/roles";
import { daysUntil, sarsDatesFor } from "@/lib/sarsDates";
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

  const load = useCallback(async () => {
    if (!user) return;
    setFailed(false);
    try {
      setPack(await loadEmployeeTaxPack(user.id, activeTaxYear));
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

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <ReportsHeader
        subtitle={pack?.name ? `${pack.name} · Employee` : "Employee"}
        taxYear={activeTaxYear}
        onYear={() => router.push("/tax-year-selector" as any)}
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 120 }}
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
            <ReportsHero
              palette={heroPaletteFor("employee")}
              label={pack.estimate != null ? estimateLabel(pack.estimate) : "Your tax position"}
              estimate={pack.estimate != null}
              amount={pack.estimate != null ? rand(Math.abs(pack.estimate)) : undefined}
              amountColour={pack.estimate != null && pack.estimate < 0 ? colour.brandTeal : colour.onNoir}
              prompt="Fill in your tax details to see your estimate"
              note={pack.estimate != null ? "Worked out from everything below" : undefined}
              onPress={() => router.push((pack.estimate != null ? "/tax-liability-summary" : "/tax-liability-inputs") as any)}
              stats={[
                { label: "Salary", value: rand(pack.totalPay), onPress: () => router.push("/my-irp5s" as any) },
                { label: "Tax paid (PAYE)", value: rand(pack.totalPaye), onPress: () => router.push("/my-irp5s" as any) },
              ]}
            />

            <ReportsSection>Your tax return</ReportsSection>
            <HomeTile
              icon="doc.text.fill"
              tone="primary"
              title="Tax return pack"
              subtitle="ITR12 worksheet, PDF or spreadsheet"
              // The pack is built around the IRP5, so it downloads once there is one.
              aside={pack.irp5s.length > 0 ? "Ready" : "Add IRP5"}
              asideTone={pack.irp5s.length > 0 ? "good" : "link"}
              onPress={() => (pack.irp5s.length > 0 ? setSheet(true) : router.push("/add-irp5-income" as any))}
            />
            {nextDate && (
              <HomeTile
                icon="calendar"
                tone="teal"
                title="SARS dates"
                subtitle={nextDate.title}
                aside={nextDate.date ? daysLabel(daysUntil(nextDate.date)) : "To be confirmed"}
                asideTone="muted"
                onPress={() => router.push("/sars-dates" as any)}
              />
            )}

            <ReportsSection>What lowers your tax</ReportsSection>
            {t && (
              <HomeTile
                icon="dollarsign.circle.fill"
                tone="primary"
                title="Travel claim"
                subtitle={`${Math.round(t.workKm).toLocaleString("en-ZA")} work km · actual costs`}
                aside={rand(t.claim)}
                onPress={() => router.push("/travel-claim" as any)}
              />
            )}
            {d && (
              <>
                <HomeTile icon="building.columns.fill" tone="primary" title="Retirement funds" subtitle="Pension, provident, RA" aside={rand(retirement)} onPress={() => router.push("/deductions" as any)} />
                <HomeTile icon="cross.case.fill" tone="teal" title="Medical credits" subtitle="Medical scheme credits" aside={rand(d.medicalCredit)} onPress={() => router.push("/deductions" as any)} />
                {d.homeOffice > 0 && <HomeTile icon="house.fill" tone="gold" title="Home office" subtitle="Working from home" aside={rand(d.homeOffice)} onPress={() => router.push("/deductions" as any)} />}
                {d.donations > 0 && <HomeTile icon="dollarsign.circle" tone="teal" title="Donations" subtitle="With a section 18A receipt" aside={rand(d.donations)} onPress={() => router.push("/deductions" as any)} />}
                {d.foreignExempt > 0 && <HomeTile icon="globe" tone="primary" title="Working abroad" subtitle="May be tax-free" aside={rand(d.foreignExempt)} onPress={() => router.push("/deductions" as any)} />}
              </>
            )}

            <ReportsSection>Records</ReportsSection>
            <HomeTile
              icon="doc.fill"
              tone="gold"
              title="IRP5s"
              subtitle={pack.irp5s.length > 0 ? `From ${[...new Set(pack.irp5s.map((r) => r.employer))].join(", ")}` : "Add the one from your employer"}
              aside={pack.irp5s.length > 0 ? String(pack.irp5s.length) : undefined}
              onPress={() => router.push((pack.irp5s.length > 0 ? "/my-irp5s" : "/add-irp5-income") as any)}
            />
            {t && <HomeTile icon="car.fill" tone="primary" title="Travel logbook" subtitle="Your work trips" onPress={() => router.push("/mileage-history" as any)} />}
            {pack.sideIncome && (
              <HomeTile
                icon="briefcase.fill"
                tone="teal"
                title="Side income"
                subtitle={`Expenses ${rand(pack.sideIncome.expenses)}`}
                aside={rand(pack.sideIncome.income)}
                onPress={() => router.push("/income-history" as any)}
              />
            )}
            <HomeTile icon="doc.zipper" tone="primary" title="Receipt photos" subtitle="Download them all" onPress={() => router.push("/export-receipts" as any)} />

            <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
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
