// Phase 2, F3 (Tax summary and Download) and download L4: the tax summary for
// someone registered for turnover tax in their own name. Shows the year's
// turnover, turnover tax, TT02 payments and what is still to pay, all worked
// out from the person's own income records (lib/tt03.ts). Download shares
// the TT03 worksheet as a PDF or CSV instead of the ITR12 deductions pack.
// Opens from Home ("Turnover tax this year"), Reports and the F2 registered
// screen. Behind the phase2_breaks flag.
import { SourceLine } from "@/components/CompanyUi";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MarkAsPaid, type PaidPeriod } from "@/components/MarkAsPaid";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { TT02_EXPLAINER, periodName } from "@/lib/companyFigures";
import { safeBack } from "@/lib/navigation";
import { fmtShortDate } from "@/lib/sarsDates";
import { TURNOVER_TAX_CHECKED, TURNOVER_TAX_RATES_YEAR, TURNOVER_TAX_SOURCE } from "@/lib/taxRules";
import { TT03_CHECKED, TT03_SOURCE, tt02DueDates } from "@/lib/tt03";
import { turnoverTaxService, type PersonalTurnover } from "@/services/turnoverTaxService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Personal TT02 explainer: the company wording, for a person.
const TT02_PERSONAL = TT02_EXPLAINER.replace("the company pays", "you pay");

export default function TurnoverTaxSummaryScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const activeTaxYear = useExpenseStore((s) => s.activeTaxYear);
  const [data, setData] = useState<PersonalTurnover | null>(null);
  const [failed, setFailed] = useState(false);
  const [marking, setMarking] = useState<PaidPeriod | null>(null);
  const [download, setDownload] = useState(false);
  const [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const [sharing, setSharing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setData(await turnoverTaxService.load(user.id, activeTaxYear));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [user, activeTaxYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const year = data?.year;
  const plan = year?.plan ?? null;
  const due = tt02DueDates(activeTaxYear);
  const today = new Date();

  if (marking && plan && user) {
    return (
      <MarkAsPaid
        period={marking}
        choices={([1, 2] as const).map((p) => ({ period: p, title: periodName(p, true) }))}
        hint="The payment reference number from your TT02."
        suggested={marking === 1 ? plan.first.estimate : plan.second.estimate}
        existing={data?.payments.find((p) => p.period === marking) ?? null}
        onBack={() => setMarking(null)}
        onSave={async (v) => {
          await turnoverTaxService.markPaid(user.id, activeTaxYear, { ...v, period: v.period === 1 ? 1 : 2 });
          setMarking(null);
          await load();
          showNotice({ title: "Payment saved." });
        }}
      />
    );
  }

  const share = async () => {
    if (!data) return;
    setSharing(true);
    try {
      if (format === "pdf") await turnoverTaxService.sharePDF(data.worksheet, activeTaxYear);
      else await turnoverTaxService.shareCSV(data.worksheet, activeTaxYear);
      setDownload(false);
      showNotice({ title: "Saved to your phone. Open it from Files or share it." });
    } catch {
      showNotice({ title: "Couldn't make the download", message: "Please try again." });
    } finally {
      setSharing(false);
    }
  };

  const line = (label: string, value: string, strong = false, last = false) => (
    <View
      key={label}
      style={{ flexDirection: "row", paddingVertical: 11, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}
    >
      <Text style={{ flex: 1, fontSize: 14.5, color: strong ? colour.text : colour.textSub, fontWeight: strong ? "700" : "400" }}>{label}</Text>
      <Text style={{ fontSize: 15, fontWeight: strong ? "800" : "700", color: colour.text }}>{value}</Text>
    </View>
  );

  const payRow = (p: 1 | 2) => {
    const paid = p === 1 ? plan?.first.paid : plan?.second.paid;
    const estimate = p === 1 ? plan?.first.estimate : plan?.second.estimate;
    const row = data?.payments.find((x) => x.period === p);
    const status = paid != null
      ? `Paid ${row ? new Date(row.paid_on).toLocaleDateString("en-ZA", { day: "numeric", month: "short" }) : ""}`.trim()
      : today > due[p] ? "Not marked as paid" : "To pay";
    return (
      <View
        key={p}
        style={{ flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: p === 2 ? 0 : 1, borderBottomColor: colour.borderLight }}
      >
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{periodName(p, true)}</Text>
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{`Due ${fmtShortDate(due[p])}`}</Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={{ fontSize: 15, fontWeight: "800", color: colour.text }}>{rand(paid ?? estimate ?? 0)}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: paid != null ? colour.statusGood : colour.statusDue, marginTop: 2 }}>{status}</Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Tax summary" subtitle={activeTaxYear} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {failed && !data ? (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>{"Couldn't load your figures. Check your internet connection and try again."}</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        ) : !data || !year ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : !data.onTurnoverTax ? (
          <Card>
            <Text style={{ fontSize: 18, fontWeight: "800", color: colour.text }}>{`Not on turnover tax in ${activeTaxYear}`}</Text>
            <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, lineHeight: 20 }}>
              {data.registeredOn
                ? `Your registration starts on ${fmtShortDate(new Date(data.registeredOn))}, after this tax year ends. Your tax for ${activeTaxYear} is normal income tax.`
                : "You have not told us you are registered for turnover tax."}
            </Text>
            <SecondaryButton label="See my income tax summary" onPress={() => router.push("/tax-liability-summary" as any)} />
          </Card>
        ) : (
          <>
            <View style={{ backgroundColor: colour.heroDark, borderRadius: 26, padding: 20, marginBottom: space.md }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2, flex: 1 }}>Turnover tax for the year</Text>
                {year.tax != null && <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.gold }}>Estimate</Text>}
              </View>
              <Text style={{ fontSize: 34, fontWeight: "800", color: colour.onNoir, marginTop: 6, letterSpacing: -0.5 }}>
                {year.tax != null ? rand(year.tax) : "No figure"}
              </Text>
              <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
                {year.tax != null
                  ? year.capitalReceipts > 0
                    ? `On sales of ${rand(year.sales.sales)}, plus half of the ${rand(year.capitalReceipts * 2)} business items sold for.`
                    : `On sales of ${rand(year.sales.sales)}.`
                  : !year.ratesKnown
                    ? `MyExpense has the turnover tax rates for ${TURNOVER_TAX_RATES_YEAR} only. Your sales for ${activeTaxYear} are ${rand(year.sales.sales)}.`
                    : `Your sales of ${rand(year.sales.sales)} are over the turnover tax limit. Speak to SARS or a tax practitioner.`}
              </Text>
            </View>

            <Card style={{ paddingVertical: 2 }}>
              {line("Turnover for the year", rand(year.sales.sales))}
              {year.capitalReceipts > 0 && line("Half of business items sold", rand(year.capitalReceipts))}
              {line("Turnover tax", year.tax != null ? rand(year.tax) : "No figure")}
              {line("Paid so far", rand(plan?.paidSoFar ?? data.payments.reduce((s, p) => s + p.amount, 0)))}
              {line("Still to pay", year.stillToPay != null ? rand(year.stillToPay) : "No figure", true, true)}
            </Card>

            {plan && (
              <>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginTop: space.md, marginBottom: 6 }}>Turnover tax payments</Text>
                <Card style={{ paddingVertical: 2 }}>
                  {payRow(1)}
                  {payRow(2)}
                </Card>
                <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20, marginTop: 4 }}>
                  {`${TT02_PERSONAL} We work out each amount from the sales you add.`}
                </Text>
                <SecondaryButton
                  label="Mark as paid"
                  onPress={() => setMarking(plan.first.paid == null && today <= due[1] ? 1 : 2)}
                />
              </>
            )}

            <Card style={{ marginTop: space.md }}>
              <Text style={{ fontSize: 14, color: colour.text, lineHeight: 20 }}>
                Your download shows a turnover tax summary instead of the ITR12 deductions pack.
              </Text>
              <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginTop: 6 }}>
                {"Your expenses don't lower turnover tax, but keep your slips. Salary, interest and rent stay on normal income tax."}
              </Text>
            </Card>

            {download ? (
              <Card style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Download your tax summary</Text>
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2, marginBottom: 10 }}>{`Tax year ${activeTaxYear} · turnover tax`}</Text>
                <OptionRow
                  option={{ value: "pdf", title: "PDF", sub: "Set out like the SARS TT03, with the same field names" }}
                  selected={format === "pdf"}
                  onPress={() => setFormat("pdf")}
                />
                <OptionRow
                  option={{ value: "csv", title: "CSV (spreadsheet)", sub: "The same field names, for Excel or Google Sheets" }}
                  selected={format === "csv"}
                  onPress={() => setFormat("csv")}
                />
                <PrimaryButton
                  label={sharing ? "Preparing..." : format === "pdf" ? "Download PDF" : "Download CSV"}
                  disabled={sharing}
                  onPress={share}
                />
              </Card>
            ) : (
              <PrimaryButton label="Download" onPress={() => setDownload(true)} />
            )}

            <SourceLine source={year.tax != null ? TURNOVER_TAX_SOURCE : TT03_SOURCE} checked={year.tax != null ? TURNOVER_TAX_CHECKED : TT03_CHECKED} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
