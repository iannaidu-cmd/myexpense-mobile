// Phase 2, C7: Company details. The company's facts, the loss from last year
// it can still use (assessed loss carried forward, lowers this year's company
// tax estimate on Home) and whether it is registered for turnover tax.
import { Choices, MONTHS, MonthField, TextField } from "@/components/CompanyUi";
import { Card, PrimaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { digitsOnly, formatCompanyRegNumber, isCompanyRegNumber, isCompanyTaxNumber, isVatNumber } from "@/lib/companyTax";
import { safeBack } from "@/lib/navigation";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useCompanyStore } from "@/stores/companyStore";
import { colour, radius, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, Switch, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// The turnover tax switch arrives with the turnover tax check (C4, part 5),
// which also switches the Home estimate to turnover tax. The table itself is
// checked against SARS (lib/taxRules.ts TURNOVER_TAX_BRACKETS). Until C4 a
// company is always on income tax, so the Home estimate is never on the
// wrong basis.
const TURNOVER_TAX_READY = false;

function Fact({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14, color: colour.textSub }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: "600", color: colour.text, flexShrink: 1, textAlign: "right" }}>{value}</Text>
    </View>
  );
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export default function CompanyDetailsScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const update = useCompanyStore((s) => s.update);
  const userId = useAuthStore((s) => s.user?.id);
  // Team (D1) opens this straight on the edit form for the trip rate.
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const [ownerName, setOwnerName] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [entity, setEntity] = useState<"pty" | "cc">("pty");
  const [regNumber, setRegNumber] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [vatNumber, setVatNumber] = useState("");
  const [yearEnd, setYearEnd] = useState(2);
  const [loss, setLoss] = useState("");
  const [turnoverTax, setTurnoverTax] = useState(false);
  const [checks, setChecks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tripRate, setTripRate] = useState("");

  useEffect(() => {
    if (userId) profileService.getProfile(userId).then((p) => setOwnerName(p?.full_name ?? null)).catch(() => {});
  }, [userId]);

  const startEdit = () => {
    if (!company) return;
    setName(company.name);
    setEntity(company.entity_type);
    setRegNumber(company.registration_number ?? "");
    setTaxNumber(company.income_tax_number ?? "");
    setVatNumber(company.vat_number ?? "");
    setYearEnd(company.year_end_month);
    setLoss(company.assessed_loss ? String(company.assessed_loss) : "");
    setTurnoverTax(company.turnover_tax_registered);
    setTripRate(company.trip_rate_per_km ? String(Number(company.trip_rate_per_km)) : "");
    setChecks(false);
    setEditing(true);
  };

  // Adjusted during render rather than in an effect, so there's no extra render.
  const [openedEdit, setOpenedEdit] = useState(false);
  if (edit && company && !openedEdit) {
    setOpenedEdit(true);
    startEdit();
  }

  const rateValue = parseFloat(tripRate.replace(/[^0-9.]/g, ""));
  const rateError = checks && tripRate.trim() && !(rateValue > 0 && rateValue <= 1000) ? "Add a rate between R0.01 and R1,000 a km." : null;

  const regError = checks && regNumber.trim() && !isCompanyRegNumber(regNumber) ? "This should look like 2024/123456/07." : null;
  const taxError = checks && taxNumber.trim() && !isCompanyTaxNumber(taxNumber) ? "A company tax number has 10 digits and starts with 9." : null;
  const vatError = checks && vatNumber.trim() && !isVatNumber(vatNumber) ? "A VAT number has 10 digits and starts with 4." : null;

  const save = async () => {
    if (!company) return;
    setChecks(true);
    if (!name.trim()) return;
    if ((regNumber.trim() && !isCompanyRegNumber(regNumber)) || (taxNumber.trim() && !isCompanyTaxNumber(taxNumber)) || (vatNumber.trim() && !isVatNumber(vatNumber))) return;
    if (tripRate.trim() && !(rateValue > 0 && rateValue <= 1000)) return;
    setSaving(true);
    try {
      const lossValue = parseFloat(loss.replace(/[^0-9.]/g, ""));
      await update(company.id, {
        name,
        entity_type: entity,
        registration_number: regNumber,
        income_tax_number: taxNumber.replace(/\s/g, ""),
        vat_number: vatNumber.replace(/\s/g, ""),
        year_end_month: yearEnd,
        assessed_loss: lossValue > 0 ? lossValue : null,
        trip_rate_per_km: rateValue > 0 ? Math.round(rateValue * 100) / 100 : null,
        turnover_tax_registered: turnoverTax,
        turnover_tax_since: turnoverTax ? company.turnover_tax_since ?? new Date().toISOString().slice(0, 10) : null,
      });
      setEditing(false);
      showNotice({ title: "Company details saved." });
    } catch {
      showNotice({ title: "Couldn't save the details", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Company details" showBack onBack={() => safeBack(router)} />
      </SafeAreaView>
    );
  }

  if (editing) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Edit details" showBack onBack={() => setEditing(false)} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
            <TextField label="Company name" value={name} onChange={setName} error={checks && !name.trim() ? "Add the company name." : null} />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>Type of company</Text>
            <Choices options={[{ value: "pty", label: "(Pty) Ltd" }, { value: "cc", label: "CC" }]} value={entity} onChange={setEntity} />
            <TextField label="Registration number" value={regNumber} onChange={(v) => setRegNumber(formatCompanyRegNumber(v))} placeholder="2024/123456/07" keyboardType="number-pad" autoCapitalize="none" maxLength={14} hint="Type the numbers only." error={regError} />
            <TextField label="Income tax number" value={taxNumber} onChange={(v) => setTaxNumber(digitsOnly(v))} placeholder="10 digits" keyboardType="number-pad" autoCapitalize="none" maxLength={10} error={taxError} />
            <TextField label="VAT number" value={vatNumber} onChange={(v) => setVatNumber(digitsOnly(v))} placeholder="10 digits" maxLength={10} keyboardType="number-pad" autoCapitalize="none" hint="Only if you are registered for VAT" error={vatError} />
            <MonthField label="Financial year ends" month={yearEnd} onChange={setYearEnd} />
            <TextField
              label="Loss from last year you can still use"
              value={loss}
              onChange={(t) => setLoss(t.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              autoCapitalize="none"
              placeholder="R 0"
              hint="Find it on last year's SARS assessment for the company, shown as the assessed loss carried forward."
            />
            <TextField
              label="Rate for work trips (R per km)"
              value={tripRate}
              onChange={(t) => setTripRate(t.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              autoCapitalize="none"
              placeholder="R 0.00"
              hint="What the company pays staff back for each km of a work trip. Your own choice. Staff never type an amount: we work it out from their km."
              error={rateError}
            />
            {TURNOVER_TAX_READY && (
            <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, padding: 16 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: colour.text }}>Registered for turnover tax</Text>
                {turnoverTax && company.turnover_tax_since && (
                  <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
                    Since {new Date(company.turnover_tax_since).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}
                  </Text>
                )}
              </View>
              <Switch value={turnoverTax} onValueChange={setTurnoverTax} trackColor={{ true: colour.primary, false: colour.border }} />
            </View>
            )}
            <PrimaryButton label={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title="Company details"
        showBack
        onBack={() => safeBack(router)}
        right={
          <TouchableOpacity onPress={startEdit} hitSlop={10}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary }}>Edit</Text>
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Card style={{ paddingVertical: 4 }}>
          <Fact label="Name" value={company.name} />
          <Fact label="Type" value={company.entity_type === "cc" ? "CC" : "(Pty) Ltd"} />
          <Fact label="Registration" value={company.registration_number ?? "Not added"} />
          <Fact label="Tax number" value={company.income_tax_number ?? "Not added"} />
          <Fact label="Year ends" value={MONTHS[company.year_end_month - 1]} />
          <Fact label="VAT number" value={company.vat_number ?? "Not registered"} last />
        </Card>
        <Card style={{ paddingVertical: 4 }}>
          <Fact label="Loss from last year you can still use" value={company.assessed_loss ? rand(company.assessed_loss) : "None"} last={!TURNOVER_TAX_READY} />
          {TURNOVER_TAX_READY && <Fact label="Registered for turnover tax" value={company.turnover_tax_registered ? "Yes" : "No"} last />}
        </Card>
        <Card style={{ paddingVertical: 4 }}>
          <Fact
            label="Rate for work trips"
            value={company.trip_rate_per_km ? `R ${Number(company.trip_rate_per_km).toFixed(2)} a km` : "Not set"}
            last
          />
        </Card>
        <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.md, marginBottom: 8 }}>Who runs it</Text>
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colour.primary, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colour.white, fontWeight: "800" }}>{initials(ownerName ?? "")}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{ownerName ?? "You"}</Text>
            <Text style={{ fontSize: 12.5, color: colour.textSub }}>Owner</Text>
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
