// SARS coverage: each staff member's year-end tax certificate figures (IRP5,
// or IT3(a) when no tax was taken off), worked out from the saved monthly
// payroll. The owner adds each person's ID and tax number here, then
// downloads the figures to issue the certificates through e@syFile or their
// payroll software. Opens from Payroll returns > Year-end. The company's
// owner, or a sole proprietor for their own staff (stores/payrollEmployer.ts);
// row security on payroll_months and payroll_people. Rules in
// lib/staffCertificates.ts.
import { SourceLine, TextField } from "@/components/CompanyUi";
import { Card, ListRow, OptionRow, PrimaryButton, Row, SecondaryButton, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet, randCents } from "@/components/TeamUi";
import { safeBack } from "@/lib/navigation";
import { emp501YearFor } from "@/lib/payroll";
import { CODE_LABEL, PART_CODES } from "@/lib/payLineParts";
import {
  CERTIFICATE_CHECKED,
  CERTIFICATE_SOURCE,
  certificateYear,
  idNumberOk,
  monthsLabel,
  taxNumberOk,
  type PayrollPerson,
  type StaffCertificate,
} from "@/lib/staffCertificates";
import { payrollService, type PayrollMonthRow } from "@/services/payrollService";
import { usePayrollEmployer } from "@/stores/payrollEmployer";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function StaffCertificatesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ year?: string }>();
  const company = usePayrollEmployer();
  const endYear = Number(params.year) >= 2000 ? Number(params.year) : emp501YearFor();

  const [months, setMonths] = useState<PayrollMonthRow[] | null>(null);
  const [people, setPeople] = useState<PayrollPerson[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<StaffCertificate | null>(null);
  const [download, setDownload] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!company) return;
    try {
      const [m, p] = await Promise.all([payrollService.months(company.key), payrollService.people(company.key)]);
      setMonths(m);
      setPeople(p);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [company]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const year = useMemo(() => (months ? certificateYear(endYear, months, people) : null), [months, people, endYear]);
  const needDetails = year ? year.people.filter((p) => p.missing.length > 0).length : 0;

  const share = async (format: "pdf" | "csv") => {
    if (!year || !company) return;
    setBusy(true);
    try {
      if (format === "pdf") await payrollService.shareCertificatesPDF(year, company.name);
      else await payrollService.shareCertificatesCSV(year, company.name);
      setDownload(false);
      showNotice({ title: "Your staff certificate figures are ready." });
    } catch {
      showNotice({ title: "Couldn't make the file", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  if (!company) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Staff tax certificates" showBack onBack={() => safeBack(router)} />
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company, or choose "Self-employed" under How you earn, to see staff tax certificates.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Staff tax certificates" subtitle={`March ${endYear - 1} to February ${endYear}`} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
          By 31 May, each person you paid gets a tax certificate for the year, and SARS gets the same figures with your year-end check. It&apos;s an IRP5 if tax was taken off their pay, or an IT3(a) if none was. These figures come from your monthly payroll.
        </Text>

        {failed && !months && (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn&apos;t load your payroll. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}
        {!months && !failed && <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 60 }} />}

        {year && year.people.length === 0 && year.unnamed.lines === 0 && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>No payroll for this tax year yet</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              Add each month&apos;s payroll with each person&apos;s name, and their certificate figures build up here.
            </Text>
          </Card>
        )}

        {year && year.unnamed.lines > 0 && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Some pay has no name</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
              {`${rand(year.unnamed.gross)} of pay in ${monthsLabel(year.unnamed.months)} was saved without a name, so it isn't on anyone's certificate yet. Open those months in payroll and add the names.`}
            </Text>
            <SecondaryButton label="Go to payroll" onPress={() => safeBack(router)} />
          </Card>
        )}

        {year && year.people.length > 0 && (
          <>
            <Card>
              {PART_CODES.filter((c) => c === "3601" || year.people.some((p) => p.codes[c] > 0)).map((c) => (
                <Row key={c} label={`${CODE_LABEL[c]} (${c})`} value={randCents(year.people.reduce((s, p) => s + p.codes[c], 0))} />
              ))}
              <Row label="PAYE (4102)" value={randCents(year.paye)} />
              <Row label="UIF (4141)" value={randCents(year.uif)} />
              <Row label="SDL (4142)" value={randCents(year.sdl)} />
              <Row label="Total on the certificates (4149)" sub="Matches the PAYE, UIF and SDL on your year-end check" value={randCents(year.total)} strong />
            </Card>

            {needDetails > 0 && (
              <Text style={{ fontSize: 13.5, color: colour.text, lineHeight: 20, marginBottom: space.sm }}>
                {`${needDetails} ${needDetails === 1 ? "person needs" : "people need"} an ID or tax number added. Tap a name to add it.`}
              </Text>
            )}

            <View style={{
              backgroundColor: colour.white, borderRadius: radius.md, borderWidth: 1, borderColor: colour.borderLight,
              paddingHorizontal: space.md, marginBottom: space.md,
            }}>
              {year.people.map((p, i) => (
                <ListRow
                  key={p.key}
                  title={p.name}
                  sub={`${p.kind} · ${monthsLabel(p.months)}${p.missing.length ? ` · Add ${p.missing.join(" and ")}` : ""}`}
                  value={rand(p.gross)}
                  onPress={() => setOpen(p)}
                  last={i === year.people.length - 1}
                />
              ))}
            </View>

            <PrimaryButton label="Download the figures" onPress={() => setDownload(true)} />
          </>
        )}

        <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginTop: space.md }}>
          Gross pay goes on the certificate as salary, less any bonus, commission, overtime or travel allowance you added as pay details on the payroll. Benefits and pension, annuity or medical aid go under their own codes too. PAYE is split between people in line with the tax tables, so use your payslips if you typed PAYE from a payroll system.
        </Text>
        <SourceLine source={CERTIFICATE_SOURCE} checked={CERTIFICATE_CHECKED} />
      </ScrollView>

      {open && (
        <PersonSheet
          cert={open}
          onClose={() => setOpen(null)}
          onSave={async (v) => {
            await payrollService.savePerson(company.key, { full_name: open.name, ...v });
            setOpen(null);
            await load();
            showNotice({ title: `Saved ${open.name}'s details.` });
          }}
        />
      )}

      <Sheet visible={download} title="Download the figures" sub="One page per person with the SARS codes, or one spreadsheet for everyone." onClose={() => setDownload(false)}>
        <OptionRow option={{ value: "pdf", title: "PDF", sub: "A page for each person, set out like the certificate" }} selected={false} onPress={() => !busy && share("pdf")} />
        <OptionRow option={{ value: "csv", title: "CSV (spreadsheet)", sub: "Everyone in one sheet, for e@syFile or your payroll software" }} selected={false} onPress={() => !busy && share("csv")} />
      </Sheet>
    </SafeAreaView>
  );
}

function PersonSheet({
  cert, onClose, onSave,
}: {
  cert: StaffCertificate;
  onClose: () => void;
  onSave: (v: { id_number: string | null; tax_number: string | null }) => Promise<void>;
}) {
  const [idNumber, setIdNumber] = useState(cert.idNumber ?? "");
  const [taxNumber, setTaxNumber] = useState(cert.taxNumber ?? "");
  const [saving, setSaving] = useState(false);
  const idBad = idNumber.trim() !== "" && !idNumberOk(idNumber);
  const taxBad = taxNumber.trim() !== "" && !taxNumberOk(taxNumber);

  return (
    <Sheet visible title={cert.name} sub={`${cert.kind} · ${monthsLabel(cert.months)}`} onClose={onClose}>
      {PART_CODES.filter((c) => c === "3601" || cert.codes[c] > 0).map((c) => (
        <Row key={c} label={`${CODE_LABEL[c]} (${c})`} value={randCents(cert.codes[c])} />
      ))}
      <Row label="PAYE (4102)" value={randCents(cert.paye)} />
      <Row label="UIF (4141)" value={randCents(cert.uif)} />
      <Row label="SDL (4142)" value={randCents(cert.sdl)} />
      <Row label="Total (4149)" value={randCents(cert.total)} strong />
      {cert.kind === "IT3(a)" && (
        <Text style={{ fontSize: 13, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
          No tax was taken off, so this is an IT3(a). SARS asks for the reason, usually that the pay was below the tax threshold.
        </Text>
      )}
      <View style={{ height: space.sm }} />
      <TextField
        label="ID or passport number"
        value={idNumber}
        onChange={(v) => setIdNumber(v.replace(/[^A-Za-z0-9]/g, "").slice(0, 20))}
        autoCapitalize="characters"
        placeholder="13-digit ID number"
        error={idBad ? "Check the number: 13 digits for an ID, or the passport number" : null}
      />
      <TextField
        label="Income tax number"
        hint="10 digits, on their payslip or SARS letters. You can register staff for tax on eFiling."
        value={taxNumber}
        onChange={(v) => setTaxNumber(v.replace(/[^0-9]/g, "").slice(0, 10))}
        keyboardType="number-pad"
        placeholder="10 digits"
        error={taxBad ? "A tax number has 10 digits" : null}
      />
      <PrimaryButton
        label={saving ? "Saving..." : "Save"}
        disabled={saving || idBad || taxBad}
        onPress={async () => {
          setSaving(true);
          try {
            await onSave({ id_number: idNumber.trim() || null, tax_number: taxNumber.trim() || null });
          } catch {
            showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
          } finally {
            setSaving(false);
          }
        }}
      />
    </Sheet>
  );
}
