// Phase 2, C6: detail screens from the company's tax breaks list.
//   kind=equipment  Writing off equipment faster: what the company can claim
//                   this year from its assets (C5), and what is still needed.
//   kind=donations  How much the company can give away a year without
//                   donations tax.
import { SourceLine } from "@/components/CompanyUi";
import { EquipmentNeeds } from "@/components/CompanyTaxBreaks";
import { Card, PrimaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { ASSET_CLASSES } from "@/lib/assets";
import {
  COMPANY_DONATIONS_EXEMPT,
  DONATIONS_TAX_CHECKED,
  DONATIONS_TAX_SOURCE,
  DONATIONS_TAX_URL,
  PERSON_DONATIONS_EXEMPT,
} from "@/lib/companyChecks";
import { safeBack } from "@/lib/navigation";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Linking, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function ConcessionDetailScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const donations = kind === "donations";

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={donations ? "Donations by the company" : "Faster write-offs"} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {donations ? (
          <>
            <Card>
              <Text style={{ fontSize: 14, color: colour.textSub }}>The company can give away each year without donations tax</Text>
              <Text style={{ fontSize: 28, fontWeight: "800", color: colour.text, marginTop: 6, letterSpacing: -0.5 }}>
                {rand(COMPANY_DONATIONS_EXEMPT)}
              </Text>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6 }}>
                For a person it is {rand(PERSON_DONATIONS_EXEMPT)} a year.
              </Text>
            </Card>
            <Text style={{ fontSize: 14, color: colour.text, lineHeight: 21 }}>
              Donations to an approved public benefit organisation with a section 18A receipt can also lower the income the company pays tax on.
            </Text>
            <SourceLine source={DONATIONS_TAX_SOURCE} checked={DONATIONS_TAX_CHECKED} />
            <PrimaryButton label="Open the SARS page" onPress={() => Linking.openURL(DONATIONS_TAX_URL)} />
          </>
        ) : !company ? (
          <Text style={{ fontSize: 14.5, color: colour.textSub }}>Open a company to see this.</Text>
        ) : (
          <>
            <Text style={{ fontSize: 15, color: colour.text, lineHeight: 22, marginBottom: space.md }}>
              Small businesses can claim the cost of equipment faster: some in one year, the rest over three years.
            </Text>
            <EquipmentNeeds company={company} />
            <SourceLine source={ASSET_CLASSES.small_business.source} checked={ASSET_CLASSES.small_business.checked ?? ""} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
