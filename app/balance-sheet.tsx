// SARS coverage: the company's year-end balances for the ITR14 balance sheet.
// The owner types each figure from the company's annual financial statements,
// in SARS's own fields for the Micro or Small Business form (lib/balanceSheet.ts).
// Loans between the company and its owners are filled in from MyExpense; the
// asset list's tax value is shown as a hint only. Opens from the company tax
// pack (app/itr14-pack.tsx). Owner only (company_balance_sheets).
import { SourceLine, TextField } from "@/components/CompanyUi";
import { Card, PrimaryButton, Row, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { BS_CHECKED, BS_SOURCE, DESCRIPTION_MAX, bsValueError, type BsField } from "@/lib/balanceSheet";
import { MONTH_NAMES, companyYearForLabel } from "@/lib/companyYear";
import { FORM_NAME, type Itr14Worksheet } from "@/lib/itr14";
import { safeBack } from "@/lib/navigation";
import { balanceSheetService, loadItr14 } from "@/services/itr14Service";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const rands = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;

export default function BalanceSheetScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const userId = useAuthStore((s) => s.user?.id);
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  const year = company ? companyYearForLabel(company.year_end_month, taxYear) : null;

  const [w, setW] = useState<Itr14Worksheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState<Record<string, string>>({});
  const [desc, setDesc] = useState<Record<string, string>>({});
  // Loan figures MyExpense filled in, so an unchanged one isn't saved as typed.
  const [fromLoans, setFromLoans] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!userId || !company || !year) return;
    try {
      const [sheet, saved] = await Promise.all([
        loadItr14(userId, company, year),
        balanceSheetService.get(company.id, year.endIso),
      ]);
      setW(sheet);
      const t: Record<string, string> = {};
      const loans: Record<string, string> = {};
      for (const l of sheet.balance?.lines ?? []) {
        const typed = saved?.values[l.field.key];
        if (typed != null) t[l.field.key] = String(typed);
        else if (l.fromLoans && l.value != null) t[l.field.key] = loans[l.field.key] = String(l.value);
      }
      setText(t);
      setFromLoans(loans);
      setDesc(saved?.descriptions ?? {});
      setFailed(false);
    } catch {
      setFailed(true);
    }
    // year is derived from these two.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, company, taxYear]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const header = <MXHeader title="Year-end balances" subtitle={company && year ? `Year ending ${MONTH_NAMES[company.year_end_month - 1].slice(0, 3)} ${year.endYear}` : undefined} showBack onBack={() => safeBack(router)} />;

  if (!company || !year) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <Text style={{ padding: space.lg, fontSize: 15, color: colour.textSub }}>Open a company to add its year-end balances.</Text>
      </SafeAreaView>
    );
  }

  const balance = w?.balance ?? null;
  const fields: BsField[] = balance?.lines.map((l) => l.field) ?? [];
  const num = (k: string) => (text[k]?.trim() ? Number(text[k]) : 0);
  const errors = Object.fromEntries(fields.map((f) => [f.key, bsValueError(f, text[f.key] ?? "")]));
  const hasError = Object.values(errors).some(Boolean);
  const totalAssets = fields.filter((f) => f.side === "asset").reduce((s, f) => s + num(f.key), 0);
  const totalEL = fields.filter((f) => f.side === "equity_liability").reduce((s, f) => s + num(f.key), 0);
  const empty = fields.filter((f) => !text[f.key]?.trim()).length;

  const save = async () => {
    setSaving(true);
    try {
      const values: Record<string, number> = {};
      for (const f of fields) {
        const t = text[f.key]?.trim();
        if (!t) continue;
        if (fromLoans[f.key] === t) continue; // still the loans figure: keep it following the loans
        values[f.key] = Number(t);
      }
      const descriptions: Record<string, string> = {};
      for (const f of fields) if (f.needsDescription && desc[f.key]?.trim() && num(f.key) > 0) descriptions[f.key] = desc[f.key].trim();
      await balanceSheetService.save(company.id, year.endIso, { values, descriptions });
      showNotice({ title: "Year-end balances saved." });
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't save", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        {failed && !w && (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text }}>Couldn&apos;t load this. Check your internet connection and try again.</Text>
            <SecondaryButton label="Try again" onPress={load} />
          </Card>
        )}
        {!w && !failed && <ActivityIndicator color={colour.primary} size="large" style={{ marginTop: 60 }} />}

        {w && !balance && (
          <Card>
            <Text style={{ fontSize: 15, color: colour.text, lineHeight: 21 }}>
              The company uses the {FORM_NAME[w.form]} form, which asks for more than MyExpense covers. Your accountant completes its balance sheet.
            </Text>
          </Card>
        )}

        {w && balance && (
          <>
            <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 20, marginBottom: space.lg }}>
              Type each figure from the company&apos;s annual financial statements, in whole rands, for the {FORM_NAME[balance.form]} form. SARS needs every field: type 0 if it doesn&apos;t apply. If the company has an assessed loss, its equity is a minus figure.
            </Text>

            {fields.map((f, i) => {
              const line = balance.lines.find((l) => l.field.key === f.key)!;
              const heading = i === 0 || fields[i - 1].group !== f.group ? f.group : null;
              const hint =
                fromLoans[f.key] != null && text[f.key] === fromLoans[f.key]
                  ? "From the loans between the company and its owners in MyExpense."
                  : line.hint != null
                    ? `Your asset list's tax value at the year end is ${rands(line.hint)}. Use the figure in your financial statements; it can differ.`
                    : undefined;
              return (
                <React.Fragment key={f.key}>
                  {heading && <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text, marginTop: space.sm, marginBottom: space.sm }}>{heading}</Text>}
                  <TextField
                    label={f.label}
                    hint={hint}
                    value={text[f.key] ?? ""}
                    onChange={(v) => setText((t) => ({ ...t, [f.key]: v.replace(f.canBeNegative ? /[^0-9-]/g : /[^0-9]/g, "").slice(0, 14) }))}
                    keyboardType={f.canBeNegative ? "numbers-and-punctuation" : "number-pad"}
                    placeholder="0"
                    error={errors[f.key]}
                  />
                  {f.needsDescription && num(f.key) > 0 && (
                    <TextField
                      label="What is it?"
                      hint="SARS asks for a short description."
                      value={desc[f.key] ?? ""}
                      onChange={(v) => setDesc((d) => ({ ...d, [f.key]: v }))}
                      maxLength={DESCRIPTION_MAX}
                      autoCapitalize="none"
                      error={desc[f.key]?.trim() ? null : "Add a description"}
                    />
                  )}
                </React.Fragment>
              );
            })}

            <Card>
              <Row label="Total assets" value={rands(totalAssets)} />
              <Row label="Total equity and liabilities" value={rands(totalEL)} />
              <Text style={{ fontSize: 13, color: totalAssets === totalEL ? colour.textSub : colour.danger, marginTop: 6, lineHeight: 19 }}>
                {totalAssets === totalEL
                  ? "They match. SARS works out both totals itself."
                  : `They differ by ${rands(Math.abs(totalAssets - totalEL))}. Check the figures against your financial statements.`}
              </Text>
              {empty > 0 && (
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>
                  {`${empty} field${empty === 1 ? " is" : "s are"} still empty.`}
                </Text>
              )}
            </Card>

            <SourceLine source={BS_SOURCE} checked={BS_CHECKED} />
            <PrimaryButton label={saving ? "Saving..." : "Save"} disabled={saving || hasError} onPress={save} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
