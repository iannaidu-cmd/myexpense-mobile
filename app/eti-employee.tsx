// Phase 2, D7: one person for the young staff incentive. The owner adds what
// their payroll already knows (born, started, pay, hours) and three yes/no
// facts; we check the SARS conditions and estimate this month's incentive.
// Opens from the young staff incentive list (eti-tracker) or from a team
// member (team-member), which fills in their name.
import { SourceLine, TextField, YesNoQuestion } from "@/components/CompanyUi";
import { Card, NumberField, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { CheckLine, FactRow, SectionLabel, longDate, randCents } from "@/components/TeamUi";
import { displayDateToISO, formatDateInputDDMMYYYY, isValidISODate, isoToDisplayDate } from "@/lib/dateInput";
import { ETI_CHECKED, ETI_FULL_MONTH_HOURS, ETI_SOURCE, etiForMonth, type EtiEmployee } from "@/lib/eti";
import { safeBack } from "@/lib/navigation";
import { teamService, type EtiEmployeeRow } from "@/services/teamService";
import { usePayrollEmployer } from "@/stores/payrollEmployer";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StatusBar, Text, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function EtiEmployeeScreen() {
  const router = useRouter();
  const company = usePayrollEmployer();
  const params = useLocalSearchParams<{ id?: string; member?: string; name?: string; year?: string; month?: string }>();
  const now = new Date();
  const year = Number(params.year) || now.getFullYear();
  const month = Number(params.month) || now.getMonth() + 1;

  const [row, setRow] = useState<EtiEmployeeRow | null | undefined>(params.id || params.member ? undefined : null);
  const [editing, setEditing] = useState(!params.id && !params.member);
  const [name, setName] = useState(params.name ?? "");
  const [born, setBorn] = useState("");
  const [started, setStarted] = useState("");
  const [ended, setEnded] = useState("");
  const [pay, setPay] = useState("");
  const [hours, setHours] = useState(String(ETI_FULL_MONTH_HOURS));
  const [validId, setValidId] = useState<boolean | null>(null);
  const [family, setFamily] = useState<boolean | null>(null);
  const [minWage, setMinWage] = useState<boolean | null>(null);
  const [checks, setChecks] = useState(false);
  const [saving, setSaving] = useState(false);

  const fill = (r: EtiEmployeeRow) => {
    setName(r.full_name);
    setBorn(isoToDisplayDate(r.date_of_birth));
    setStarted(isoToDisplayDate(r.start_date));
    setEnded(r.end_date ? isoToDisplayDate(r.end_date) : "");
    setPay(String(r.monthly_pay));
    setHours(String(r.hours_a_month));
    setValidId(r.has_valid_id);
    setFamily(r.is_connected_person);
    setMinWage(r.paid_minimum_wage);
  };

  useEffect(() => {
    if (!company || (!params.id && !params.member)) return;
    teamService
      .etiEmployees(company.key)
      .then((list) => {
        const r = list.find((x) => (params.id ? x.id === params.id : x.member_id === params.member)) ?? null;
        setRow(r);
        if (r) fill(r);
        else setEditing(true);
      })
      .catch(() => setRow(null));
  }, [company, params.id, params.member]);

  const bornIso = displayDateToISO(born);
  const startIso = displayDateToISO(started);
  const endIso = ended.trim() ? displayDateToISO(ended) : null;
  const payValue = parseFloat(pay);
  const hoursValue = parseFloat(hours);
  const errors = {
    name: !name.trim() ? "Add their name." : null,
    born: !isValidISODate(bornIso) ? "Add their date of birth as DD/MM/YYYY." : null,
    started: !isValidISODate(startIso) ? "Add the day they started as DD/MM/YYYY." : null,
    ended: endIso && (!isValidISODate(endIso) || endIso < startIso) ? "Add the last day as DD/MM/YYYY, after they started." : null,
    pay: !(payValue >= 0 && payValue <= 9999999.99) || pay.trim() === "" ? "Add their pay before tax for a month." : null,
    hours: !(hoursValue > 0 && hoursValue <= 744) ? "Add the hours they work in a month." : null,
    yesNo: validId == null || family == null || minWage == null ? "Answer the three questions." : null,
  };
  const valid = Object.values(errors).every((e) => e == null);

  const save = async () => {
    if (!company) return;
    setChecks(true);
    if (!valid) return;
    setSaving(true);
    try {
      await teamService.saveEtiEmployee(company.key, {
        id: row?.id,
        member_id: row?.member_id ?? params.member ?? null,
        full_name: name,
        date_of_birth: bornIso,
        start_date: startIso,
        end_date: endIso,
        monthly_pay: Math.round(payValue * 100) / 100,
        hours_a_month: hoursValue,
        has_valid_id: !!validId,
        is_connected_person: !!family,
        paid_minimum_wage: !!minWage,
        works_in_sez: row?.works_in_sez ?? false,
      });
      const list = await teamService.etiEmployees(company.key);
      const saved = list.find((x) => (row?.id ? x.id === row.id : x.full_name === name.trim() && x.start_date === startIso)) ?? null;
      setRow(saved);
      setEditing(false);
      showNotice({ title: "Saved.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't save this person", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!row) return;
    showNotice({
      title: `Remove ${row.full_name} from the incentive list?`,
      message: "Only this list changes. Nothing else about them is removed.",
      confirmLabel: "Remove",
      cancelLabel: "Keep",
      destructive: true,
      onConfirm: async () => {
        try {
          await teamService.deleteEtiEmployee(row.id);
          safeBack(router);
        } catch {
          showNotice({ title: "Couldn't remove them", message: "Please check your internet connection and try again." });
        }
      },
    });
  };

  if (row === undefined) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Young staff incentive" showBack onBack={() => safeBack(router)} />
        <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
      </SafeAreaView>
    );
  }

  if (editing || !row) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader
          title={row ? "Edit employee" : "Add an employee"}
          showBack
          onBack={() => (row ? setEditing(false) : safeBack(router))}
        />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
            <Text style={{ fontSize: 14, color: colour.textSub, marginBottom: space.lg, lineHeight: 20 }}>
              Use the figures from your payroll. We check the SARS conditions. We never suggest changes to pay or hiring.
            </Text>
            <TextField label="Full name" value={name} onChange={setName} error={checks ? errors.name : null} maxLength={120} />
            <TextField
              label="Date of birth"
              value={born}
              onChange={(t) => setBorn(formatDateInputDDMMYYYY(t))}
              placeholder="DD/MM/YYYY"
              keyboardType="number-pad"
              autoCapitalize="none"
              maxLength={10}
              error={checks ? errors.born : null}
            />
            <TextField
              label={company?.kind === "person" ? "Started working for you" : "Started working for the company"}
              value={started}
              onChange={(t) => setStarted(formatDateInputDDMMYYYY(t))}
              placeholder="DD/MM/YYYY"
              keyboardType="number-pad"
              autoCapitalize="none"
              maxLength={10}
              error={checks ? errors.started : null}
            />
            <TextField
              label="Last day (if they have left)"
              value={ended}
              onChange={(t) => setEnded(formatDateInputDDMMYYYY(t))}
              placeholder="DD/MM/YYYY"
              keyboardType="number-pad"
              autoCapitalize="none"
              maxLength={10}
              error={checks ? errors.ended : null}
            />
            <NumberField
              label="Pay a month, before tax"
              value={pay}
              onChange={setPay}
              prefix="R"
              hint={checks && errors.pay ? errors.pay : undefined}
            />
            <NumberField
              label="Hours worked in a month"
              value={hours}
              onChange={setHours}
              hint={checks && errors.hours ? errors.hours : `A full month is ${ETI_FULL_MONTH_HOURS} hours or more.`}
            />
            <YesNoQuestion title="Do they have a valid South African ID or asylum seeker permit?" value={validId} onChange={setValidId} />
            <YesNoQuestion
              title="Are they an owner, or a family member of one?"
              sub="Including you. A family member is, for example, a spouse, child, parent, brother or sister."
              value={family}
              onChange={setFamily}
            />
            <YesNoQuestion
              title="Are they paid at least the minimum wage?"
              sub="The national minimum wage, or the minimum for their sector."
              value={minWage}
              onChange={setMinWage}
            />
            {checks && errors.yesNo && <Text style={{ fontSize: 12.5, color: colour.danger }}>{errors.yesNo}</Text>}
            <PrimaryButton label={saving ? "Saving..." : "Save"} onPress={save} disabled={saving || !company} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const e: EtiEmployee = row;
  const r = etiForMonth(e, year, month);
  const periodLine = r.period === "first" ? "First 12 months" : r.period === "second" ? "Months 13 to 24" : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title={row.full_name}
        showBack
        onBack={() => safeBack(router)}
        right={
          <TouchableOpacity onPress={() => setEditing(true)} hitSlop={10}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary }}>Edit</Text>
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Card>
          <Text style={{ fontSize: 13, fontWeight: "700", color: r.qualifies ? colour.statusGood : colour.textSub }}>
            {r.qualifies ? "May qualify" : "Does not qualify"}
          </Text>
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 8 }}>{`${MONTH_NAMES[month - 1]} ${year} · Estimate`}</Text>
          <Text style={{ fontSize: 28, fontWeight: "800", color: colour.text, marginTop: 2 }}>{randCents(r.amount)}</Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
            {r.qualifies
              ? `${periodLine}. Your payroll claims this on the EMP201, the monthly payroll form you send to SARS.`
              : r.reason}
          </Text>
        </Card>

        <Card style={{ paddingVertical: 4 }}>
          <FactRow label="Started" value={longDate(row.start_date)} />
          <FactRow label="Born" value={longDate(row.date_of_birth)} />
          <FactRow label="Pay a month" value={randCents(row.monthly_pay)} />
          <FactRow label="Hours a month" value={String(row.hours_a_month)} />
          <FactRow label="Months employed" value={String(r.monthsEmployed)} last={!row.end_date} />
          {row.end_date ? <FactRow label="Last day" value={longDate(row.end_date)} last /> : null}
        </Card>

        <SectionLabel>SARS conditions</SectionLabel>
        <Card>
          {r.checks.map((c) => (
            <CheckLine key={c.id} ok={c.ok} text={c.label} />
          ))}
          <SourceLine source={ETI_SOURCE} checked={ETI_CHECKED} />
        </Card>

        <PrimaryButton label="Done" onPress={() => safeBack(router)} />
        <SecondaryButton label="Remove from this list" onPress={remove} />
      </ScrollView>
    </SafeAreaView>
  );
}
