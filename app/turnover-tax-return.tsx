// Phase 2, C15: the turnover tax return (TT03). A company on turnover tax
// files the TT03 instead of the ITR14 by default, 12 months after its year
// end, at a SARS office by appointment (not on eFiling). Opens from the TT03
// row in the company's SARS dates. Wording and dates: lib/sarsDates.ts.
import { SourceLine } from "@/components/CompanyUi";
import { Card, PrimaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { safeBack } from "@/lib/navigation";
import {
  companySarsDatesFor,
  fmtShortDate,
  TT03_CHECKED,
  TT03_HOW,
  TT03_ITR14_NOTE,
  TT03_SOURCE,
  TT03_TITLE,
  TT03_URL,
} from "@/lib/sarsDates";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React from "react";
import { Linking, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function TurnoverTaxReturnScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const next = company
    ? companySarsDatesFor({ yearEndMonth: company.year_end_month, hasPayroll: false, turnoverTax: true }).find((d) =>
        d.id.startsWith("co-tt03-"),
      )
    : undefined;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={TT03_TITLE} subtitle={company?.name} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {!company ? (
          <Text style={{ fontSize: 14.5, color: colour.textSub }}>Open a company to see this.</Text>
        ) : (
          <>
            {next?.date && (
              <Card>
                <Text style={{ fontSize: 14, color: colour.textSub }}>Due</Text>
                <Text style={{ fontSize: 24, fontWeight: "800", color: colour.text, marginTop: 4, letterSpacing: -0.4 }}>
                  {fmtShortDate(next.date)}
                </Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>{next.detail.split(". ")[0]}</Text>
              </Card>
            )}
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: 4 }}>How to submit it</Text>
            <Text style={{ fontSize: 14, color: colour.text, lineHeight: 21, marginBottom: space.md }}>{TT03_HOW}</Text>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: 4 }}>When you also need an ITR14</Text>
            <Text style={{ fontSize: 14, color: colour.text, lineHeight: 21 }}>{TT03_ITR14_NOTE}</Text>
            <SourceLine source={TT03_SOURCE} checked={TT03_CHECKED} />
            <PrimaryButton label="Open the SARS page" onPress={() => Linking.openURL(TT03_URL)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
