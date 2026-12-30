// Phase 2, C5: Things you own (the asset register). Things the company buys to
// use for years, what each can claim this year, and sold items. Opens from
// Tax breaks (C6), the ITR14 pack (C8) and company Reports. Sums in
// lib/assets.ts; the total here is what lowers the company tax estimate.
import { Card, PrimaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { ASSET_CLASSES, assetYear, assetsYearTotals } from "@/lib/assets";
import { companyYearForLabel } from "@/lib/companyYear";
import { safeBack } from "@/lib/navigation";
import { assetService, type Asset } from "@/services/assetService";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const monthYear = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-ZA", { month: "short", year: "numeric" });

export default function AssetsScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const [list, setList] = useState<Asset[] | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!company) return;
      let live = true;
      assetService
        .list(company.id)
        .then((l) => live && (setList(l), setFailed(false)))
        .catch(() => live && setFailed(true));
      return () => { live = false; };
    }, [company]),
  );

  const header = <MXHeader title="Things you own" subtitle={company?.name} showBack onBack={() => safeBack(router)} />;
  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see what it owns.</Text>
      </SafeAreaView>
    );
  }
  const year = companyYearForLabel(company.year_end_month, taxYear);
  const add = () => router.push("/asset-form" as any);
  const totals = list ? assetsYearTotals(list, company.year_end_month, year) : null;
  const sold = list?.find((a) => a.sold_on && assetYear(a, company.year_end_month, year).sold && assetYear(a, company.year_end_month, year).recoupment > 0);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {failed && !list ? (
          <Text style={{ fontSize: 15, color: colour.textSub }}>Couldn't load your list. Check your internet connection and pull back in to try again.</Text>
        ) : !list ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : list.length === 0 ? (
          <View style={{ alignItems: "center", paddingTop: space.xl }}>
            <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: colour.primary, alignItems: "center", justifyContent: "center" }}>
              <IconSymbol name="briefcase.fill" size={26} color={colour.white} />
            </View>
            <Text style={{ fontSize: 19, fontWeight: "800", color: colour.text, marginTop: space.md }}>Nothing added yet</Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, textAlign: "center", lineHeight: 21, paddingHorizontal: space.md }}>
              Add things the business buys to use for years, like laptops, tools or a bakkie. Their cost is claimed bit by bit.
            </Text>
            <View style={{ alignSelf: "stretch" }}>
              <PrimaryButton label="Add something" onPress={add} />
            </View>
          </View>
        ) : (
          <>
            <Card>
              <Text style={{ fontSize: 13, color: colour.textSub }}>You can claim this year, about</Text>
              <Text style={{ fontSize: 28, fontWeight: "800", color: colour.text, marginTop: 2, letterSpacing: -0.4 }}>
                {rand(totals!.allowances + totals!.lossesOnSale)}
              </Text>
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                Part of what these cost, spread over the years you use them. Estimate for {year.label}.
              </Text>
              {totals!.recoupments > 0 && (
                <Text style={{ fontSize: 13, color: colour.text, marginTop: 8, lineHeight: 19 }}>
                  {rand(totals!.recoupments)} from things sold counts as income this year.
                </Text>
              )}
            </Card>
            <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, paddingHorizontal: 16 }}>
              {list.map((a, i) => {
                const y = assetYear(a, company.year_end_month, year);
                const right = a.sold_on ? "Sold" : y.yearOfUse < 1 ? "Next year" : rand(y.allowance);
                return (
                  <TouchableOpacity
                    key={a.id}
                    onPress={() => router.push({ pathname: "/asset-form", params: { id: a.id } } as any)}
                    activeOpacity={0.8}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: i === list.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight }}
                  >
                    <View style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: a.sold_on ? colour.gold : colour.primary, alignItems: "center", justifyContent: "center" }}>
                      <IconSymbol name={a.sold_on ? "tag.fill" : "briefcase.fill"} size={18} color={colour.white} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>{a.name}</Text>
                      <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
                        {a.sold_on
                          ? `Bought ${monthYear(a.in_use_on)} · Sold ${monthYear(a.sold_on)}`
                          : `Cost ${rand(a.cost)} · ${ASSET_CLASSES[a.asset_class].title}`}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 15, fontWeight: "800", color: a.sold_on ? colour.textSub : colour.text }}>{right}</Text>
                    <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
                  </TouchableOpacity>
                );
              })}
            </View>
            {sold && (
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: space.md, lineHeight: 19 }}>
                Because you sold {sold.name} for more than what was left to claim, part of the sale counts as income this year. We have added it to the company tax estimate for you.
              </Text>
            )}
            <PrimaryButton label="Add something" onPress={add} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
