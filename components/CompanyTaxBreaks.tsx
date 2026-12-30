// Phase 2, C6: Tax breaks to check, for the open company. Each row shows the
// company's own result (plain status text, never a pill) and opens its check:
// small business corporation (C3), turnover tax (C4), writing off equipment
// (C5 detail), the young staff incentive (D7, on the Growth plan), special
// economic zones (C10) and donations by the company.
import { Card, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { SectionLabel, cardStyle } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { EMPTY_TURNOVER_ANSWERS, sezResult, turnoverResult } from "@/lib/companyChecks";
import { sbcResult } from "@/lib/companyTax";
import { companyYearForLabel } from "@/lib/companyYear";
import { isCompanyPlan, planIncludes } from "@/lib/companyPlans";
import { assetService } from "@/services/assetService";
import type { Company } from "@/services/companyService";
import { companyTaxService } from "@/services/companyTaxService";
import { teamService } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

type Status = { text: string; tone: "good" | "due" | "muted" } | null;

/** What the equipment write-off still needs: assets added, and the small
 *  business answers that decide which write-off applies. */
export function equipmentNeeds(company: Company, assetCount: number) {
  const sbcOpen = [
    company.owners_all_people,
    company.owners_hold_other_shares,
    company.investment_or_personal_services_over_20pct,
  ].filter((v) => v == null).length;
  return { noAssets: assetCount === 0, sbcOpen };
}

function Row({
  icon, title, sub, status, onPress, last,
}: { icon: string; title: string; sub: string; status: Status; onPress: () => void; last?: boolean }) {
  const toneColour = status?.tone === "good" ? colour.statusGood : status?.tone === "due" ? colour.statusDue : colour.textSub;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={{
        flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight,
      }}
    >
      <IconSymbol name={icon as any} size={20} color={colour.primary} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{title}</Text>
        <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
          {sub}
          {status ? <Text style={{ color: toneColour, fontWeight: "600" }}>{`  ${status.text}`}</Text> : null}
        </Text>
      </View>
      <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
    </TouchableOpacity>
  );
}

export function CompanyTaxBreaks({ company }: { company: Company }) {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [income, setIncome] = useState<number | null>(null);
  const [assetCount, setAssetCount] = useState<number | null>(null);
  const [growth, setGrowth] = useState<boolean | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let live = true;
      const year = companyYearForLabel(company.year_end_month, taxYear);
      companyTaxService.yearTotals(userId, company, year).then((t) => live && setIncome(t.income)).catch(() => {});
      assetService.list(company.id).then((l) => live && setAssetCount(l.length)).catch(() => {});
      teamService
        .planOf(company.id)
        .then((p) => live && setGrowth(planIncludes(isCompanyPlan(p) ? p : null, "growth")))
        .catch(() => {});
      return () => { live = false; };
    }, [userId, company, taxYear]),
  );

  const sbc = income == null ? null : sbcResult(company, income);
  const sbcStatus: Status = !sbc
    ? null
    : sbc.status === "may_qualify"
      ? { text: "May qualify", tone: "good" }
      : sbc.status === "does_not_qualify"
        ? { text: "Does not qualify", tone: "muted" }
        : { text: "Not checked yet", tone: "due" };

  const tt = company.turnover_tax_answers
    ? turnoverResult({ ...EMPTY_TURNOVER_ANSWERS, ...company.turnover_tax_answers }, company.year_end_month, income ?? 0)
    : null;
  const ttStatus: Status = company.turnover_tax_registered
    ? { text: "Registered", tone: "good" }
    : company.year_end_month !== 2
      ? { text: "Does not qualify", tone: "muted" }
      : !tt || tt.status === "not_answered"
        ? { text: "Not checked yet", tone: "due" }
        : tt.status === "may_qualify"
          ? { text: "May qualify", tone: "good" }
          : { text: "Does not qualify", tone: "muted" };

  const needs = assetCount == null ? null : equipmentNeeds(company, assetCount);
  const eqStatus: Status = !needs
    ? null
    : needs.noAssets
      ? { text: "Nothing added yet", tone: "muted" }
      : needs.sbcOpen > 0
        ? { text: "Check needed", tone: "due" }
        : { text: "Up to date", tone: "good" };

  const sez = sezResult(company.sez_check);
  const sezStatus: Status =
    sez.status === "check_needed"
      ? { text: "Check needed", tone: "due" }
      : sez.status === "does_not_apply"
        ? { text: "Does not apply", tone: "muted" }
        : { text: "Not checked yet", tone: "due" };

  const go = (path: string) => () => router.push(path as any);

  return (
    <View style={[cardStyle, { paddingVertical: 2, paddingHorizontal: 16 }]}>
      <Row icon="building.2.fill" title="Small company with lower tax rates" sub="Small business corporation (SBC)" status={sbcStatus} onPress={go("/sbc-check")} />
      <Row icon="percent" title="Simple tax on sales" sub="Turnover tax" status={ttStatus} onPress={go("/turnover-tax-check")} />
      <Row icon="wrench.fill" title="Writing off equipment" sub="Assets and buildings" status={eqStatus} onPress={go("/concession-detail?kind=equipment")} />
      <Row
        icon="person.2.fill"
        title="Tax break for hiring young people"
        sub="ETI"
        status={growth === false ? { text: "Growth plan", tone: "muted" } : null}
        onPress={go("/eti-tracker")}
      />
      <Row icon="mappin" title="Special economic zone" sub="Lower rate in approved zones" status={sezStatus} onPress={go("/sez-check")} />
      <Row icon="dollarsign.circle.fill" title="Donations by the company" sub="How much it can give each year" status={null} onPress={go("/concession-detail?kind=donations")} last />
    </View>
  );
}

/** C6 detail for writing off equipment: this year's claim from the asset
 *  list, and what is still needed before it is final. */
export function EquipmentNeeds({ company }: { company: Company }) {
  const router = useRouter();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [count, setCount] = useState<number | null>(null);
  const [claim, setClaim] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      const year = companyYearForLabel(company.year_end_month, taxYear);
      assetService.list(company.id).then((l) => live && setCount(l.length)).catch(() => {});
      assetService.allowancesForYear(company, year).then((n) => live && setClaim(n)).catch(() => {});
      return () => { live = false; };
    }, [company, taxYear]),
  );

  if (count == null) return null;
  const needs = equipmentNeeds(company, count);
  const items: { title: string; sub: string; path: string }[] = [];
  if (needs.noAssets) items.push({ title: "Things the company owns", sub: "Add equipment, vehicles or buildings", path: "/assets" });
  if (needs.sbcOpen > 0)
    items.push({
      title: "Small business check",
      sub: `Answer ${needs.sbcOpen} more question${needs.sbcOpen === 1 ? "" : "s"}`,
      path: "/sbc-check",
    });

  return (
    <>
      <Card>
        <Text style={{ fontSize: 13, fontWeight: "700", color: items.length ? colour.statusDue : colour.statusGood }}>
          {items.length ? "Check needed" : "Up to date"}
        </Text>
        <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 8 }}>You can claim this year, about</Text>
        <Text style={{ fontSize: 24, fontWeight: "800", color: colour.text, marginTop: 2 }}>{claim == null ? "..." : rand(claim)}</Text>
        <Text style={{ fontSize: 12, color: colour.textSub, marginTop: 2 }}>Estimate, from {count} thing{count === 1 ? "" : "s"} the company owns</Text>
      </Card>
      {items.length > 0 && (
        <>
          <SectionLabel>What we still need</SectionLabel>
          <View style={[cardStyle, { paddingVertical: 2, paddingHorizontal: 16, marginBottom: 12 }]}>
            {items.map((it, i) => (
              <Row key={it.path} icon={it.path === "/assets" ? "briefcase.fill" : "building.2.fill"} title={it.title} sub={it.sub} status={null} onPress={() => router.push(it.path as any)} last={i === items.length - 1} />
            ))}
          </View>
        </>
      )}
      {items.length > 0 ? (
        <PrimaryButton label="Finish the check" onPress={() => router.push(items[0].path as any)} />
      ) : (
        <SecondaryButton label="See what the company owns" onPress={() => router.push("/assets" as any)} />
      )}
    </>
  );
}
