// SARS coverage: add or change one thing a person or the open company sold
// (capital gains). Opens from Things you sold; with ?id= it edits that sale.
// Rules in lib/capitalGains.ts. Behind phase2_breaks.
import { TextField } from "@/components/CompanyUi";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Card, NumberField, OptionRow, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { DateRow } from "@/components/DateRow";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { COMPANY_DISPOSAL_KINDS, countedGain, disposalError, disposalGain, DISPOSAL_KINDS, type Disposal, type DisposalKind } from "@/lib/capitalGains";
import { useActiveCompany } from "@/stores/companyStore";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import { CGT_PRIMARY_RESIDENCE_EXCLUSION } from "@/lib/taxRules";
import { capitalGainService } from "@/services/capitalGainService";
import { useAuthStore } from "@/stores/authStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const money = (t: string) => t.replace(/[^0-9.]/g, "");

export default function ThingSoldScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuthStore();
  const company = useActiveCompany();
  const kinds = company ? COMPANY_DISPOSAL_KINDS : DISPOSAL_KINDS;
  const [loading, setLoading] = useState(!!id);
  const [kind, setKind] = useState<DisposalKind | null>(null);
  const [description, setDescription] = useState("");
  const [soldOn, setSoldOn] = useState(localISODate(new Date()));
  const [proceeds, setProceeds] = useState("");
  const [baseCost, setBaseCost] = useState("");
  const [sellingCosts, setSellingCosts] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!id) return;
    capitalGainService
      .get(id)
      .then((d) => {
        if (!d) return;
        setKind(d.kind);
        setDescription(d.description);
        setSoldOn(d.sold_on);
        setProceeds(String(d.proceeds));
        setBaseCost(String(d.base_cost));
        setSellingCosts(d.selling_costs ? String(d.selling_costs) : "");
      })
      .catch(() => showNotice({ title: "Couldn't open this sale", message: "Please check your internet connection and try again.", tone: "problem" }))
      .finally(() => setLoading(false));
  }, [id]);

  const problem = kind
    ? disposalError({ description, sold_on: soldOn, acquired_on: null, proceeds, base_cost: baseCost })
    : "Choose what you sold.";
  const preview: Disposal | null = kind && !problem
    ? {
        id: id ?? "new", kind, description, acquired_on: null, sold_on: soldOn,
        proceeds: Number(proceeds), base_cost: Number(baseCost), selling_costs: Number(sellingCosts || "0"),
      }
    : null;

  const save = async () => {
    if (!user || !preview) return;
    setSaving(true);
    const input = {
      kind: preview.kind, description: preview.description, acquired_on: null, sold_on: preview.sold_on,
      proceeds: preview.proceeds, base_cost: preview.base_cost, selling_costs: preview.selling_costs,
    };
    try {
      if (id) await capitalGainService.update(id, input);
      else await capitalGainService.add(user.id, input);
      showNotice({ title: id ? "Sale updated" : "Sale added", tone: "success" });
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't save this sale", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!id) return;
    setConfirmDelete(false);
    try {
      await capitalGainService.remove(id);
      showNotice({ title: "Sale removed", tone: "success" });
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't remove this sale", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title={id ? "Something you sold" : "Add something you sold"} showBack onBack={() => safeBack(router)} />
      {loading ? (
        <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>{company ? "What did the company sell?" : "What did you sell?"}</Text>
          {kinds.map((k) => (
            <OptionRow key={k.value} option={k} selected={kind === k.value} onPress={() => setKind(k.value)} />
          ))}

          {kind && (
            <View style={{ marginTop: space.md }}>
              <TextField label="Name it" value={description} onChange={setDescription} maxLength={80} />
              <DateRow label="Day you sold it" value={soldOn} onChange={setSoldOn} />
              <View style={{ height: space.md }} />
              <NumberField
                label={company ? "What it sold for" : "What you sold it for"}
                hint="The full price, before any fees came off."
                value={proceeds}
                onChange={(t) => setProceeds(money(t))}
                prefix="R"
              />
              <NumberField
                label={company ? "What it cost the company" : "What it cost you"}
                hint={company && kind === "business_asset"
                  ? "The full price the company paid for it. If it is on Things you own, mark it sold there too: that covers the wear and tear claimed before, and this adds only the profit above what it cost."
                  : kind === "main_home" || kind === "property"
                  ? "What you paid, plus transfer costs and what you spent improving it. Not repairs or upkeep."
                  : "What you paid for it, plus the fees to buy it. If you owned it before 1 October 2001, ask a tax practitioner for its value on that day."}
                value={baseCost}
                onChange={(t) => setBaseCost(money(t))}
                prefix="R"
              />
              <NumberField
                label="Costs of selling it"
                hint="Agent's commission, broker fees or advertising. Leave it empty if there were none."
                value={sellingCosts}
                onChange={(t) => setSellingCosts(money(t))}
                prefix="R"
              />
              {problem && description.trim() !== "" && proceeds !== "" && baseCost !== "" && (
                <Text style={{ fontSize: 12.5, color: colour.danger, marginBottom: space.md }}>{problem}</Text>
              )}
              {preview && (
                <Card>
                  <Row label={disposalGain(preview) < 0 ? (company ? "The company's loss" : "Your loss") : (company ? "The company's profit" : "Your profit")} value={rand(Math.abs(disposalGain(preview)))} strong />
                  {kind === "main_home" && (
                    <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 18 }}>
                      {`The first ${rand(CGT_PRIMARY_RESIDENCE_EXCLUSION)} of profit on your main home is not taxed, so ${rand(Math.abs(countedGain(preview)))} counts. If you used part of it for work or rented it out, speak to a registered tax practitioner.`}
                    </Text>
                  )}
                </Card>
              )}
            </View>
          )}

          <PrimaryButton label={saving ? "Saving..." : id ? "Save changes" : "Add"} disabled={!preview || saving} onPress={save} />
          {id && <SecondaryButton label="Remove this sale" onPress={() => setConfirmDelete(true)} />}
        </ScrollView>
      )}
      <ConfirmModal
        visible={confirmDelete}
        title="Remove this sale?"
        message={company ? "It comes off the company's capital gains for the year." : "It comes off your capital gains for the year."}
        confirmLabel="Remove"
        destructive
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </SafeAreaView>
  );
}
