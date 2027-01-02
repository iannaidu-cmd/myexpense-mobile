// Phase 2, C17: Dividends. For owners who pay themselves through dividends.
// The company keeps back dividends tax (20%; usually nil for a South African
// company shareholder), sends the DTR01 on eFiling and pays the tax by the
// last business day of the month after the dividend is paid.
// Opens from the company owner's Me tab and company Reports.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { DateRow } from "@/components/DateRow";
import { Card, OptionRow, PrimaryButton, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import {
  DIVIDENDS_TAX_CHECKED,
  DIVIDENDS_TAX_SOURCE,
  dividendsTax,
  type DividendRecipient,
} from "@/lib/companyFigures";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import { dividendsTaxDue, fmtShortDate } from "@/lib/sarsDates";
import { companyTaxService, type Dividend } from "@/services/companyTaxService";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const RECIPIENTS: { value: DividendRecipient; title: string; sub: string }[] = [
  { value: "sa_person", title: "A person living in South Africa", sub: "Dividends tax of 20%" },
  { value: "sa_company", title: "A South African company", sub: "Usually no dividends tax" },
  { value: "non_resident", title: "Someone living outside South Africa", sub: "20%, or less under a tax treaty" },
];

const day = (iso: string) => fmtShortDate(new Date(`${iso}T00:00:00`));
const first = (n: string) => n.trim().split(/\s+/)[0];

export default function DividendsScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const [list, setList] = useState<Dividend[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    if (!company) return;
    try {
      setList(await companyTaxService.dividends(company.id));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [company]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Dividends" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to see its dividends.</Text>
      </SafeAreaView>
    );
  }

  if (adding || (list && list.length === 0)) {
    return (
      <PayDividend
        companyName={company.name}
        onBack={() => (list && list.length > 0 ? setAdding(false) : safeBack(router))}
        onSave={async (d) => {
          await companyTaxService.addDividend(company.id, d);
          setAdding(false);
          await load();
        }}
      />
    );
  }

  const owing = (list ?? []).filter((d) => d.tax_amount > 0 && !d.tax_paid_on);
  const next = owing.length ? [...owing].sort((a, b) => a.tax_due_on.localeCompare(b.tax_due_on))[0] : null;
  const owingTotal = owing.filter((d) => d.tax_due_on === next?.tax_due_on).reduce((s, d) => s + d.tax_amount, 0);

  const update = async (d: Dividend, patch: Partial<Pick<Dividend, "dtr01_sent_on" | "tax_paid_on">>, msg: string) => {
    try {
      await companyTaxService.updateDividend(d.id, patch);
      await load();
      showNotice({ title: msg, tone: "success" });
    } catch {
      showNotice({ title: "Couldn't save that", message: "Please check your internet connection and try again.", tone: "problem" });
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Dividends" subtitle={company.name} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {failed && !list ? (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn't load your dividends. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        ) : !list ? (
          <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 80 }} />
        ) : (
          <>
            {next ? (
              <>
                <View style={{ backgroundColor: colour.heroEmployerBg, borderRadius: 26, padding: 20, marginBottom: space.md }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: colour.onNoir2 }}>Dividends tax to pay</Text>
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.gold }}>Due {day(next.tax_due_on)}</Text>
                  </View>
                  <Text style={{ fontSize: 34, fontWeight: "800", color: colour.onNoir, marginTop: 6, letterSpacing: -0.5 }}>{rand(owingTotal)}</Text>
                  <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 6, lineHeight: 19 }}>
                    On the {rand(next.amount)} dividend paid to {next.recipient_name} on {day(next.paid_on)}.
                  </Text>
                </View>
                <Card>
                  <Step n={1} text="Send the dividend details (DTR01) on eFiling" done={!!next.dtr01_sent_on} />
                  <Step n={2} text="SARS fills in the return (DTR02) for you" done={!!next.dtr01_sent_on} />
                  <Step n={3} text={`Pay ${rand(next.tax_amount)} by ${day(next.tax_due_on)}`} done={!!next.tax_paid_on} last />
                </Card>
              </>
            ) : (
              <Card>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>No dividends tax to pay</Text>
                <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                  Every dividend below is paid up, or had no dividends tax.
                </Text>
              </Card>
            )}

            <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, paddingHorizontal: 16 }}>
              {list.map((d, i) => (
                <View key={d.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: i === list.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight }}>
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>Dividend to {d.recipient_name}</Text>
                    <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
                      Paid {day(d.paid_on)}
                      {d.tax_amount > 0 ? (d.tax_paid_on ? ` · Tax paid ${day(d.tax_paid_on)}` : ` · Tax due ${day(d.tax_due_on)}`) : ""}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 15.5, fontWeight: "800", color: colour.text }}>{rand(d.amount)}</Text>
                    <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>Tax {rand(d.tax_amount)}</Text>
                  </View>
                </View>
              ))}
            </View>

            <SourceLine source={DIVIDENDS_TAX_SOURCE} checked={DIVIDENDS_TAX_CHECKED} />
            {next && !next.dtr01_sent_on && (
              <>
                <Card style={{ marginTop: space.md }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: 6 }}>Your DTR01 details</Text>
                  <Fact label="Date paid" value={day(next.paid_on)} />
                  <Fact label="Amount of the dividend" value={rand(next.amount)} />
                  <Fact label="Beneficial owner" value={next.recipient_name} />
                  <Fact label="Dividends tax withheld" value={rand(next.tax_amount)} last />
                </Card>
                <PrimaryButton
                  label="I've sent the DTR01"
                  onPress={() => update(next, { dtr01_sent_on: localISODate(new Date()) }, "DTR01 marked as sent.")}
                />
              </>
            )}
            {next && next.dtr01_sent_on && (
              <PrimaryButton
                label="Mark as paid"
                onPress={() => update(next, { tax_paid_on: localISODate(new Date()) }, "Dividends tax marked as paid.")}
              />
            )}
            <SecondaryButton label="Pay a dividend" onPress={() => setAdding(true)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Step({ n, text, done, last }: { n: number; text: string; done: boolean; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: done ? colour.brandTeal : colour.primary, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 13, fontWeight: "800", color: colour.white }}>{done ? "✓" : n}</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 14.5, color: colour.text, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

function Fact({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 9, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14, color: colour.textSub }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.text }}>{value}</Text>
    </View>
  );
}

function PayDividend({
  companyName, onBack, onSave,
}: {
  companyName: string;
  onBack: () => void;
  onSave: (d: { recipientName: string; recipientType: DividendRecipient; amount: number; paidOn: Date }) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<DividendRecipient>("sa_person");
  const [paidOn, setPaidOn] = useState(localISODate(new Date()));
  const [saving, setSaving] = useState(false);
  const value = Number(amount);
  const ok = Number.isFinite(value) && value > 0 && value <= 9_999_999_999.99 && name.trim().length > 0;
  const tax = ok ? dividendsTax(value, type) : 0;
  const paid = new Date(`${paidOn}T00:00:00`);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Pay a dividend" subtitle={companyName} showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <TextField
          label="Amount of the dividend"
          value={amount}
          onChange={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <TextField label="Paid to" value={name} onChange={setName} placeholder="Shareholder's name" maxLength={120} />
        {RECIPIENTS.map((r) => (
          <OptionRow key={r.value} option={r} selected={type === r.value} onPress={() => setType(r.value)} />
        ))}
        <View style={{ height: space.sm }} />
        <DateRow label="Date paid" value={paidOn} onChange={setPaidOn} />
        {ok && (
          <Card style={{ marginTop: space.md }}>
            <Fact label="Dividends tax" value={rand(tax)} />
            <Fact label={`${first(name)} receives`} value={rand(value - tax)} />
            <Fact label="Pay SARS by" value={tax > 0 ? fmtShortDate(dividendsTaxDue(paid)) : "Nothing to pay"} last />
          </Card>
        )}
        <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20, marginTop: space.sm }}>
          The company keeps back the dividends tax and pays it to SARS. If the shareholder is a South African company, there is usually no dividends tax.
        </Text>
        <PrimaryButton
          label={saving ? "Saving..." : "Save dividend"}
          disabled={!ok || saving}
          onPress={async () => {
            setSaving(true);
            try {
              await onSave({ recipientName: name, recipientType: type, amount: value, paidOn: paid });
            } catch {
              showNotice({ title: "Couldn't save the dividend", message: "Please check your internet connection and try again.", tone: "problem" });
            } finally {
              setSaving(false);
            }
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
