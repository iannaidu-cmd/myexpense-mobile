// SARS coverage: things a person sold this tax year (capital gains). Lists
// each sale with its profit or loss, and shows how much is taxed: the year's
// total, less the annual exclusion and last year's unused loss, then 40%.
// Opens from Me (people, no company open) and the "Selling your home" tax
// break. With a company open it is the company's sales instead: its own
// financial year, no yearly tax-free amount, 80% taxed (opens from the
// company tax pack). Rules in lib/capitalGains.ts. Behind phase2_breaks.
import { Card, ListRow, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { SourceLine } from "@/components/CompanyUi";
import {
  capitalGainYear, companyCapitalGainYear, companyDisposalYear, countsForTurnover, disposalGain, disposalTaxYear, DISPOSAL_KINDS,
  turnoverSalesThreeYears,
  type Disposal,
} from "@/lib/capitalGains";
import { onTurnoverTaxFor } from "@/lib/tt03";
import { profileService } from "@/services/profileService";
import { useActiveCompany } from "@/stores/companyStore";
import { safeBack } from "@/lib/navigation";
import { CGT_ANNUAL_EXCLUSION, CGT_INCLUSION_RATE_COMPANY, CGT_INCLUSION_RATE_PERSON, TURNOVER_ASSET_DISPOSAL_LIMIT, taxYearForDate } from "@/lib/taxRules";
import { capitalGainService } from "@/services/capitalGainService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const kindTitle = (k: Disposal["kind"]) => DISPOSAL_KINDS.find((x) => x.value === k)?.title ?? "";
// The company's own financial year; the year picker label is the year it ends in.
const signed = (n: number) => (n < 0 ? `- ${rand(-n)}` : rand(n));

export default function ThingsSoldScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const company = useActiveCompany();
  const companyId = company?.id ?? null;
  const [all, setAll] = useState<Disposal[] | null>(null);
  const [failed, setFailed] = useState(false);
  // A person on turnover tax: business items go into turnover instead.
  const [ttRegisteredOn, setTtRegisteredOn] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setAll(await capitalGainService.list(user.id, companyId));
      if (!companyId) {
        const p = await profileService.getProfile(user.id).catch(() => null);
        setTtRegisteredOn(p?.turnover_tax_registered_on ?? null);
      }
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [user, companyId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const yearOf = (d: Disposal) => (company ? companyDisposalYear(company.year_end_month, d) : disposalTaxYear(d));
  const thisYear = (all ?? []).filter((d) => yearOf(d) === taxYear);
  const onTurnover = !company && onTurnoverTaxFor(ttRegisteredOn, taxYear);
  const toTurnover = onTurnover ? thisYear.filter((d) => countsForTurnover(d, false)) : [];
  // On turnover tax (the person, or the company): sales over the limit in
  // three years mean the business has to leave turnover tax.
  const ttBusiness = company ? !!company.turnover_tax_registered : onTurnover;
  const threeYearSales =
    ttBusiness && all
      ? turnoverSalesThreeYears(all, !!company, taxYear, yearOf, !company && ttRegisteredOn ? taxYearForDate(ttRegisteredOn) : null)
      : 0;
  const overSalesLimit = threeYearSales > TURNOVER_ASSET_DISPOSAL_LIMIT;
  const year = all
    ? company
      ? companyCapitalGainYear(all, company.year_end_month, taxYear)
      : capitalGainYear(all.filter((d) => !toTurnover.includes(d)), taxYear)
    : null;
  const pct = Math.round((company ? CGT_INCLUSION_RATE_COMPANY : CGT_INCLUSION_RATE_PERSON) * 100);
  // Earlier loss that came off this year's profit.
  const lossUsed = year ? Math.min(year.lossBroughtForward, Math.max(0, year.total - year.annualExclusionUsed)) : 0;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={company ? "Things the company sold" : "Things you sold"} subtitle={company ? `${company.name} · ${taxYear}` : taxYear} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          {company
            ? "Add shares, property, equipment or goodwill the company sold in this financial year. If it made a profit, 80% of it is added to the company's taxable income. Stock it sells as part of trading is income, not this."
            : "Add shares, crypto, property or business items you sold this tax year. If you made a profit, part of it is taxed. Leave out things you used yourself, like your car, furniture or clothes."}
        </Text>

        {all === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}
        {failed && (
          <Card>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load what you sold. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}

        {year && (thisYear.length > 0 || year.lossBroughtForward > 0) && (
          <Card>
            <Row label="Profit or loss this year" value={signed(year.total)} />
            {year.annualExclusionUsed > 0 && (
              <Row label="Tax-free part" sub={`The first ${rand(CGT_ANNUAL_EXCLUSION)} each year`} value={`- ${rand(year.annualExclusionUsed)}`} />
            )}
            {lossUsed > 0 && <Row label="Loss from earlier years" value={`- ${rand(lossUsed)}`} />}
            <Row label={company ? `Added to the company's taxable income (${pct}%)` : `Added to your taxed income (${pct}%)`} value={rand(year.taxableCapitalGain)} strong />
            {year.lossCarriedForward > 0 && (
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 18 }}>
                {`${rand(year.lossCarriedForward)} of loss is left. It comes off next year's profit.`}
              </Text>
            )}
          </Card>
        )}

        {toTurnover.length > 0 && (
          <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginTop: space.sm }}>
            {`You're on turnover tax this year, so business items you sold are not taxed here. Half of what they sold for (${rand(toTurnover.reduce((s, d) => s + Number(d.proceeds), 0) / 2)}) is added to your turnover instead.`}
          </Text>
        )}

        {overSalesLimit && (
          <Card>
            <Text style={{ fontSize: 14, fontWeight: "700", color: colour.danger, marginBottom: 4 }}>
              {company ? "The company can't stay on turnover tax" : "You can't stay on turnover tax"}
            </Text>
            <Text style={{ fontSize: 13.5, color: colour.text, lineHeight: 19 }}>
              {`Business property and equipment sold over this year and the two before it came to ${rand(threeYearSales)}. That is more than ${rand(TURNOVER_ASSET_DISPOSAL_LIMIT)}, so SARS takes ${company ? "the company" : "you"} off turnover tax. Speak to SARS or a tax practitioner about switching back to normal tax.`}
            </Text>
          </Card>
        )}

        {thisYear.length > 0 && (
          <View style={{
            backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
            paddingHorizontal: space.md, marginVertical: space.md,
          }}>
            {thisYear.map((d, i) => (
              <ListRow
                key={d.id}
                title={d.description}
                sub={kindTitle(d.kind)}
                value={signed(disposalGain(d))}
                onPress={() => router.push(`/thing-sold?id=${d.id}` as any)}
                last={i === thisYear.length - 1}
              />
            ))}
          </View>
        )}

        {all && thisYear.length === 0 && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>Nothing sold in {taxYear}</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              If you sold nothing of value this year, there is nothing to add.
            </Text>
          </Card>
        )}

        {all && <PrimaryButton label="Add something you sold" onPress={() => router.push("/thing-sold" as any)} />}

        {!company && <Text style={{ fontSize: 12.5, color: colour.textHint, marginTop: space.lg, lineHeight: 18 }}>
          If you buy and sell shares or crypto often to make money, SARS sees that as business income. Add it as income instead. Sales inside a tax-free savings account are not taxed.
        </Text>}
        <SourceLine source="SARS capital gains tax page" checked="1 Jan 2027" />
      </ScrollView>
    </SafeAreaView>
  );
}
