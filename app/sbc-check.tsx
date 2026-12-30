// Phase 2, C3: Small business corporation check. Companies only. The owner's
// three answers (first given in C1 step 3) can be changed here; the R20
// million test comes from the company's own income for the year. Opens from
// the Small business corporation card on company Home.
import { SourceLine, YesNoQuestion } from "@/components/CompanyUi";
import { Card, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { COMPANY_TAX_CHECKED, sbcResult, type SbcResult } from "@/lib/companyTax";
import { safeBack } from "@/lib/navigation";
import { SBC_TURNOVER_LIMIT } from "@/lib/taxRules";
import { companyYearForLabel } from "@/lib/companyYear";
import { companyTaxService } from "@/services/companyTaxService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useCompanyStore } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SOURCE = "SARS small business corporation guide";

export default function SbcCheckScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const update = useCompanyStore((s) => s.update);
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);

  // What was tapped on this visit; until then, the saved answers.
  const [pickedAllPeople, setAllPeople] = useState<boolean | undefined>(undefined);
  const [pickedOtherShares, setOtherShares] = useState<boolean | undefined>(undefined);
  const [pickedOver20, setOver20] = useState<boolean | undefined>(undefined);
  const allPeople = pickedAllPeople ?? company?.owners_all_people ?? null;
  const otherShares = pickedOtherShares ?? company?.owners_hold_other_shares ?? null;
  const over20 = pickedOver20 ?? company?.investment_or_personal_services_over_20pct ?? null;
  const [income, setIncome] = useState<number | null>(null);
  const [result, setResult] = useState<SbcResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId || !company) return;
    // The company's financial year, as on company Home (lib/companyFigures.ts).
    companyTaxService
      .yearTotals(userId, company, companyYearForLabel(company.year_end_month, taxYear))
      .then((t) => setIncome(t.income))
      .catch(() => {});
  }, [userId, company, taxYear]);

  const seeResult = async () => {
    if (!company) return;
    setSaving(true);
    try {
      const answers = {
        owners_all_people: allPeople,
        owners_hold_other_shares: otherShares,
        investment_or_personal_services_over_20pct: over20,
      };
      await update(company.id, { ...answers, sbc_checked_at: new Date().toISOString() });
      setResult(sbcResult(answers, income ?? 0));
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  if (result && result.status !== "not_answered") {
    const yes = result.status === "may_qualify";
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Small business corporation" showBack onBack={() => setResult(null)} />
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <Card>
            <Text style={{ fontSize: 13, fontWeight: "700", color: yes ? colour.brandTeal : colour.textSub }}>
              {yes ? "May qualify" : "Does not qualify"}
            </Text>
            <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
              {yes
                ? "Your company may count as a small business corporation"
                : "Your company does not count as a small business corporation"}
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
              {yes
                ? "That means it may pay a lower tax rate, and can write off some things it buys faster."
                : result.reason}
            </Text>
            <SourceLine source={SOURCE} checked={COMPANY_TAX_CHECKED} />
          </Card>
          <PrimaryButton label="Done" onPress={() => safeBack(router)} />
          {!yes && <SecondaryButton label="Change my answers" onPress={() => setResult(null)} />}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Small business corporation" showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3 }}>
          Does your company count as a small business corporation?
        </Text>
        <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, marginBottom: space.lg, lineHeight: 20 }}>
          Only for companies, (Pty) Ltd or CC. Sole proprietors and freelancers do not need this check.
        </Text>
        <YesNoQuestion title="Are all the owners people?" sub="Not other companies or trusts." value={allPeople} onChange={setAllPeople} />
        <YesNoQuestion
          title="Do any owners also own shares in another company?"
          sub="Shares listed on a stock exchange, unit trusts and some co-operatives don't count."
          value={otherShares}
          onChange={setOtherShares}
        />
        <YesNoQuestion
          title="Does 20% or more of the income come from investments or personal services?"
          sub="Personal services means work the owners do themselves, like consulting."
          value={over20}
          onChange={setOver20}
        />
        <Card>
          <Text style={{ fontSize: 13, color: colour.textSub }}>Income this year</Text>
          <Text style={{ fontSize: 20, fontWeight: "800", color: colour.text, marginTop: 2 }}>
            {income == null ? "..." : rand(income)}
          </Text>
          <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 4 }}>
            {income != null && income > SBC_TURNOVER_LIMIT ? "Over R20 million" : "Under R20 million"}, from the income you add.
          </Text>
        </Card>
        <PrimaryButton
          label={saving ? "Saving..." : "See my result"}
          onPress={seeResult}
          disabled={saving || !company || allPeople == null || otherShares == null || over20 == null}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
