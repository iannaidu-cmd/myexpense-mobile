// Phase 2, part 5: C8 Company tax pack (ITR14) and download L3.
// The pack is shown on screen first: the tax estimate, what's missing, the
// income and expense totals, the asset register, the tax breaks checked and
// the small business answers. Each section opens its screen. Download opens
// a sheet to pick PDF or CSV (lib/itr14.ts, services/itr14Service.ts).
// A company on turnover tax sees the TT03 note first; "I also need to file
// an ITR14" opens the normal pack (lib/sarsDates.ts TT03 wording).
// Opens from company Reports and the ITR14 row in the company's SARS dates.
import { SourceLine } from "@/components/CompanyUi";
import { CompanyTaxBreaks } from "@/components/CompanyTaxBreaks";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet } from "@/components/TeamUi";
import { MONTH_NAMES, companyYearForLabel } from "@/lib/companyYear";
import {
  FORM_NAME,
  ITR14_GUIDE_CHECKED,
  ITR14_GUIDE_SOURCE,
  SMALL_GROSS_INCOME_LIMIT,
  type Itr14Missing,
  type Itr14Worksheet,
} from "@/lib/itr14";
import { safeBack } from "@/lib/navigation";
import { isEnabled } from "@/lib/featureFlags";
import { TT03_HOW, TT03_ITR14_NOTE, TT03_TITLE } from "@/lib/sarsDates";
import { loadItr14, shareItr14CSV, shareItr14PDF } from "@/services/itr14Service";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** How many missing records to list before "See all". */
const MISSING_SHOWN = 5;

function SectionHead({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", marginTop: space.md, marginBottom: 8 }}>
      <Text style={{ flex: 1, fontSize: 16, fontWeight: "800", color: colour.text }}>{title}</Text>
      {action && onPress && (
        <TouchableOpacity onPress={onPress} hitSlop={10}>
          <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function Row({ label, value, last, tone }: { label: string; value: string; last?: boolean; tone?: string }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14.5, color: colour.text }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: "700", color: tone ?? colour.text }}>{value}</Text>
    </View>
  );
}

const answer = (v: boolean | null) => (v == null ? "Not answered" : v ? "Yes" : "No");

export default function Itr14PackScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const year = company ? companyYearForLabel(company.year_end_month, taxYear) : null;

  const [w, setW] = useState<Itr14Worksheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [alsoItr14, setAlsoItr14] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId || !company || !year) return;
    try {
      setW(await loadItr14(userId, company, year));
      setFailed(false);
    } catch {
      setFailed(true);
    }
    // year is derived from these two.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, company, taxYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!company || !year) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Company tax pack" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its tax pack.</Text>
      </SafeAreaView>
    );
  }

  const yearEnding = `year ending ${MONTH_NAMES[company.year_end_month - 1].slice(0, 3)} ${year.endYear}`;
  const turnover = company.turnover_tax_registered;
  const showTt03First = turnover && !alsoItr14;
  const openMissing = (m: Itr14Missing) => {
    if (m.kind === "no_slip" || m.kind === "big_equipment") router.push({ pathname: "/expense-detail", params: { id: m.id! } } as any);
    else if (m.kind === "sbc_questions") router.push("/sbc-check" as any);
    else router.push("/company-details" as any);
  };
  const download = async () => {
    if (!w) return;
    setBusy(true);
    try {
      if (format === "pdf") await shareItr14PDF(w, company, year, turnover ? TT03_ITR14_NOTE : undefined);
      else await shareItr14CSV(w, company, year);
      setSheet(false);
      showNotice({ title: "Your tax pack is ready. Save it to Files or share it." });
    } catch {
      showNotice({ title: "Couldn't make the tax pack", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Company tax pack" subtitle={`${company.name} · ${yearEnding}`} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {showTt03First ? (
          <>
            <Card>
              <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>{TT03_TITLE}</Text>
              <Text style={{ fontSize: 14, color: colour.text, lineHeight: 21, marginTop: 6 }}>
                The company is registered for turnover tax, so it usually files a TT03 instead of the ITR14. {TT03_HOW}
              </Text>
              <Text style={{ fontSize: 14, color: colour.text, lineHeight: 21, marginTop: 8 }}>{TT03_ITR14_NOTE}</Text>
            </Card>
            <PrimaryButton label="See the TT03 details" onPress={() => router.push("/turnover-tax-return" as any)} />
            <SecondaryButton label="I also need to file an ITR14" onPress={() => setAlsoItr14(true)} />
          </>
        ) : failed && !w ? (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn't load your figures. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        ) : !w ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : (
          <>
            <View style={{ backgroundColor: colour.heroEmployerBg, borderRadius: 26, padding: 20, marginBottom: space.md }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2, flex: 1 }}>Company tax this year</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.gold }}>Estimate</Text>
              </View>
              <Text style={{ fontSize: 34, fontWeight: "800", color: colour.onNoir, marginTop: 6, letterSpacing: -0.5 }}>{rand(w.estimate.tax)}</Text>
              <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
                ITR14 ({FORM_NAME[w.form]}) · {yearEnding} · {w.estimate.basis}.
              </Text>
            </View>

            {turnover && (
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20, marginBottom: space.sm }}>{TT03_ITR14_NOTE}</Text>
            )}

            {w.missing.length > 0 && (
              <Card>
                <Text style={{ fontSize: 16, fontWeight: "800", color: colour.statusDue }}>
                  {w.missing.length === 1 ? "1 thing missing" : `${w.missing.length} things missing`}
                </Text>
                {w.missing.slice(0, MISSING_SHOWN).map((m, i) => (
                  <TouchableOpacity
                    key={`${m.kind}-${m.id ?? i}`}
                    onPress={() => openMissing(m)}
                    activeOpacity={0.8}
                    style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colour.borderLight }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{m.title}</Text>
                    <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>{m.sub}</Text>
                  </TouchableOpacity>
                ))}
                {w.missing.length > MISSING_SHOWN && (
                  <TouchableOpacity onPress={() => router.push("/expense-history" as any)} style={{ paddingTop: 12 }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>See all expenses</Text>
                  </TouchableOpacity>
                )}
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 10, lineHeight: 18 }}>
                  You can still download the pack. Anything not filled in is marked in it.
                </Text>
              </Card>
            )}

            <SectionHead title="Income and expenses" action="See all" onPress={() => router.push("/expense-history" as any)} />
            <Card style={{ paddingVertical: 2 }}>
              <Row label="Income" value={rand(w.totals.sales + w.totals.otherIncome)} />
              <Row label="Expenses" value={rand(w.totals.expenses)} />
              <Row label="Profit" value={rand(w.totals.netProfit)} last />
            </Card>

            <SectionHead title="Things you own" action="Register" onPress={() => router.push("/assets" as any)} />
            <Card style={{ paddingVertical: 2 }}>
              <Row
                label={w.totals.assetCount === 1 ? "1 item" : `${w.totals.assetCount} items`}
                value={w.totals.assetCount ? `cost ${rand(w.totals.assetCost)}` : "None added"}
              />
              <Row label="You can claim this year" value={rand(w.totals.allowances)} tone={colour.statusGood} last />
            </Card>

            {w.balanceSheet.length > 0 && (
              <>
                <SectionHead title="Loans with owners" action="Open" onPress={() => router.push("/owner-loans" as any)} />
                <Card style={{ paddingVertical: 2 }}>
                  {w.balanceSheet.map((l, i) => (
                    <Row
                      key={`${l.side}:${l.label}`}
                      label={l.side === "asset" ? "Owners owe the company" : "The company owes owners"}
                      value={rand(l.rands)}
                      last={i === w.balanceSheet.length - 1}
                    />
                  ))}
                </Card>
              </>
            )}

            {w.balance && (
              <>
                <SectionHead
                  title="Year-end balances"
                  action={w.balance.missing.length === w.balance.lines.length ? "Add" : "Change"}
                  onPress={() => router.push("/balance-sheet" as any)}
                />
                <Card style={{ paddingVertical: 2 }}>
                  <Row label="Total assets" value={rand(w.balance.totalAssets)} />
                  <Row label="Total equity and liabilities" value={rand(w.balance.totalEquityAndLiabilities)} />
                  <Row
                    label={w.balance.complete ? "Ready for the ITR14" : w.balance.missing.length ? `${w.balance.missing.length} fields still empty` : w.balance.needDescription.length ? "Descriptions still needed" : "The totals don't match"}
                    value={w.balance.complete ? "Done" : "To do"}
                    tone={w.balance.complete ? colour.statusGood : colour.statusDue}
                    last
                  />
                </Card>
              </>
            )}

            {isEnabled("phase2_breaks") && (
              <>
                <SectionHead title="Things the company sold" action={w.capitalGains ? "Open" : "Add"} onPress={() => router.push("/things-sold" as any)} />
                <Card style={{ paddingVertical: 2 }}>
                  {w.capitalGains ? (
                    <Row label="Added to taxable income (80% of the profit)" value={rand(w.totals.capitalGain)} last />
                  ) : (
                    <Row label="Shares, property or business items sold at a profit" value="None added" last />
                  )}
                </Card>
              </>
            )}

            <SectionHead title="Tax breaks you checked" />
            <CompanyTaxBreaks company={company} />

            <SectionHead title="Small business answers" action="Change" onPress={() => router.push("/sbc-check" as any)} />
            <Card style={{ paddingVertical: 2 }}>
              <Row label="All owners are people" value={answer(company.owners_all_people)} />
              <Row label="Shares in other companies" value={answer(company.owners_hold_other_shares)} />
              <Row label="Income R20 million or less" value={answer(w.totals.sales + w.totals.otherIncome <= SMALL_GROSS_INCOME_LIMIT)} last />
            </Card>

            <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginTop: space.md }}>
              {FORM_NAME[w.form]} form. {w.formNote}
            </Text>
            <Text style={{ fontSize: 13.5, color: colour.text, lineHeight: 20, marginTop: space.sm }}>
              This pack helps you or your accountant fill in the company&apos;s tax return (ITR14). It does not send it to SARS.
            </Text>
            <SourceLine source={ITR14_GUIDE_SOURCE} checked={ITR14_GUIDE_CHECKED} />
            <PrimaryButton label={w.missing.length ? "Download anyway" : "Download"} onPress={() => setSheet(true)} />
          </>
        )}
      </ScrollView>

      <Sheet visible={sheet} title="Download the company tax pack" sub={`Year ending ${MONTH_NAMES[company.year_end_month - 1].slice(0, 3)} ${year.endYear} · ${company.name}`} onClose={() => setSheet(false)}>
        <OptionRow
          option={{ value: "pdf", title: "PDF", sub: "Set out like the SARS ITR14, with the same field names" }}
          selected={format === "pdf"}
          onPress={() => setFormat("pdf")}
        />
        <OptionRow
          option={{ value: "csv", title: "CSV (spreadsheet)", sub: "The same labels, for Excel or Google Sheets" }}
          selected={format === "csv"}
          onPress={() => setFormat("csv")}
        />
        <PrimaryButton label={busy ? "Making the pack..." : format === "pdf" ? "Download PDF" : "Download CSV"} disabled={busy} onPress={download} />
      </Sheet>
    </SafeAreaView>
  );
}
