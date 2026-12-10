// Phase 2, B8: Your tax pack. The Reports tab for an employee
// (phase2_employee builds): the estimate, then income and tax from the IRP5s,
// travel, deductions and side income, each opening its screen. "Download"
// shares it as a PDF (with the travel logbook) or a CSV.
import { Card, PrimaryButton, Row, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { estimateLabel, packIsEmpty, percent, type EmployeeTaxPack as Pack } from "@/lib/employeeTaxPack";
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

const ALLOWANCE_ROW: Record<"3701" | "3702" | "3703", string> = {
  "3701": "Travel allowance, code 3701",
  "3702": "Travel reimbursement, code 3702",
  "3703": "Travel reimbursement, code 3703",
};

function SectionHead({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: 4 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>{title}</Text>
      {link && onLink && (
        <TouchableOpacity onPress={onLink} hitSlop={8}>
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.primary }}>{link}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

type Format = "pdf" | "csv";

export function EmployeeTaxPack() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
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

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Reports" subtitle={`Tax year ${activeTaxYear} · for your ITR12`} />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 120 }}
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
            {/* Estimate */}
            {pack.estimate != null ? (
              <View style={{ backgroundColor: colour.noir, borderRadius: radius.xl, padding: 20, marginBottom: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: colour.onNoir2 }}>{estimateLabel(pack.estimate)}</Text>
                  <View style={{ borderRadius: radius.pill, borderWidth: 1, borderColor: colour.onNoir2, paddingHorizontal: 9, paddingVertical: 2 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: colour.onNoir2 }}>Estimate</Text>
                  </View>
                </View>
                <Text style={{ fontSize: 40, fontWeight: "800", letterSpacing: -1.5, color: colour.onNoir, marginTop: 4 }}>
                  {rand(Math.abs(pack.estimate))}
                </Text>
                <Text style={{ fontSize: 13.5, color: colour.onNoir2, marginTop: 6 }}>Worked out from everything below.</Text>
              </View>
            ) : (
              <Card>
                <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>See your estimate</Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, marginBottom: 12 }}>
                  Fill in your tax details to see what SARS may owe you, or what you may owe.
                </Text>
                <PrimaryButton label="Fill in my tax details" onPress={() => router.push("/tax-liability-inputs" as any)} />
              </Card>
            )}

            {/* Income and tax */}
            <Card>
              {pack.irp5s.length === 0 ? (
                <>
                  <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text }}>Income and tax</Text>
                  <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, marginBottom: 12, lineHeight: 19 }}>
                    Add your IRP5 for this tax year. Your pay and the tax already taken off come from it.
                  </Text>
                  <PrimaryButton label="Add my IRP5" onPress={() => router.push("/add-irp5-income" as any)} />
                </>
              ) : (
                <>
                  <SectionHead
                    title="Income and tax"
                    link={`${pack.irp5s.length} IRP5${pack.irp5s.length === 1 ? "" : "s"}`}
                    onLink={() => router.push("/my-irp5s" as any)}
                  />
                  <Row label="Total pay" value={rand(pack.totalPay)} />
                  <Row label="Tax already taken off" value={rand(pack.totalPaye)} />
                  {pack.allowances.map((a) => (
                    <Row key={a.code} label={ALLOWANCE_ROW[a.code]} value={rand(a.amount)} />
                  ))}
                </>
              )}
            </Card>

            {/* Travel (only when they may claim) */}
            {t && (
              <Card>
                <SectionHead title="Travel" link="Logbook" onLink={() => router.push("/mileage-history" as any)} />
                <Row
                  label="Work km"
                  value={`${Math.round(t.workKm).toLocaleString("en-ZA")} of ${Math.round(t.totalKm).toLocaleString("en-ZA")}`}
                />
                <Row label="Work share" value={t.workShare != null ? percent(t.workShare) : "Add odometer"} />
                <Row label="Way you claim" value="Actual costs" />
                <TouchableOpacity onPress={() => router.push("/travel-claim" as any)} activeOpacity={0.8}>
                  <Row label="Travel claim" value={rand(t.claim)} strong />
                </TouchableOpacity>
              </Card>
            )}

            {/* Deductions */}
            {d && (
              <Card>
                <SectionHead title="Deductions" link="See all" onLink={() => router.push("/deductions" as any)} />
                <Row label="Retirement fund contributions" value={rand(retirement)} />
                <Row label="Medical scheme credits" value={rand(d.medicalCredit)} />
                {d.homeOffice > 0 && <Row label="Home office" value={rand(d.homeOffice)} />}
                {d.donations > 0 && <Row label="Donations" value={rand(d.donations)} />}
                {d.foreignExempt > 0 && <Row label="Working abroad, may be tax-free" value={rand(d.foreignExempt)} />}
              </Card>
            )}

            {/* Side income (B10) */}
            {pack.sideIncome && (
              <Card>
                <SectionHead title="Side income" link="See all" onLink={() => router.push("/income-history" as any)} />
                <Row label="Income" value={rand(pack.sideIncome.income)} />
                <Row label="Expenses" value={rand(pack.sideIncome.expenses)} />
              </Card>
            )}

            <Text style={{ fontSize: 13, color: colour.textSub, marginBottom: 14, lineHeight: 19 }}>
              Keep your logbook and proof of costs for five years.
            </Text>
            {/* The pack is built around the IRP5, so it downloads once there is one. */}
            {pack.irp5s.length > 0 && <PrimaryButton label="Download" onPress={() => setSheet(true)} />}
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
