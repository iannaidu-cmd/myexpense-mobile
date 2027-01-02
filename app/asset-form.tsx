// Phase 2, C5: Add an asset, or change one (sold, deleted). New assets start
// with the asset class; the way it is claimed comes from the class and the
// small business check (lib/assets.ts) and is saved with the asset.
//
// Extra 4: with no company open, a self-employed person adds to their own
// list (phase2_breaks). No small business or zone classes, a work share, and
// it can start from an expense (expenseId): that expense is then claimed
// through the asset instead of in full (lib/personalAssets.ts).
import { SourceLine, TextField } from "@/components/CompanyUi";
import { DateRow } from "@/components/DateRow";
import { Card, OptionRow, PrimaryButton, SecondaryButton, YES_NO, rand } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import {
  APPROVED_SEZ,
  ASSET_CLASSES,
  CLASS_ORDER,
  LOW_VALUE_LIMIT,
  SEZ_ALLOWANCE_ENDS,
  UDZ_IN_USE_BY,
  UDZ_KINDS,
  udzDeveloperShare,
  allowanceMethod,
  assetYear,
  methodLine,
  needsUsefulLife,
  type AllowanceMethod,
  type AssetClass,
  type UdzKind,
} from "@/lib/assets";
import { sbcResult } from "@/lib/companyTax";
import { isEnabled } from "@/lib/featureFlags";
import { PERSONAL_CLASS_ORDER, PERSONAL_YEAR_END_MONTH, businessUseError, personalAssetYear } from "@/lib/personalAssets";
import { deductibleBase, expenseService } from "@/services/expenseService";
import { profileService } from "@/services/profileService";
import { companyYearForLabel } from "@/lib/companyYear";
import { localISODate } from "@/lib/dateInput";
import { safeBack } from "@/lib/navigation";
import { assetService, personalOwner, type Asset } from "@/services/assetService";
import { companyTaxService } from "@/services/companyTaxService";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany, useSideRole } from "@/stores/companyStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const money = (t: string) => t.replace(/[^0-9.]/g, "");
const fmtDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

export default function AssetFormScreen() {
  const router = useRouter();
  const { id, expenseId } = useLocalSearchParams<{ id?: string; expenseId?: string }>();
  const company = useActiveCompany();
  const userId = useAuthStore((s) => s.user?.id);
  const side = useSideRole();
  const taxYear = useExpenseStore((s) => s.activeTaxYear);
  // Extra 4: a self-employed person's own list.
  const personal = !company && !!userId && isEnabled("phase2_breaks") && side === "self_employed";
  const [vatRegistered, setVatRegistered] = useState(false);
  const [businessUse, setBusinessUse] = useState("100");
  const [fromExpense, setFromExpense] = useState<string | null>(null);

  const [existing, setExisting] = useState<Asset | null>(null);
  const [cls, setCls] = useState<AssetClass | null>(null);
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [inUseOn, setInUseOn] = useState(localISODate(new Date()));
  const [life, setLife] = useState("");
  const [newAndUnused, setNewAndUnused] = useState<boolean | null>(null);
  const [smallSolar, setSmallSolar] = useState<boolean | null>(null);
  // Zone buildings (SARS limits, lib/assets.ts).
  const [sezZone, setSezZone] = useState<string | null>(null);
  const [sezQualifies, setSezQualifies] = useState<boolean | null>(null);
  const [udzKind, setUdzKind] = useState<UdzKind | null>(null);
  const [udzDeveloper, setUdzDeveloper] = useState<boolean | null>(null);
  const [udzOwnTrade, setUdzOwnTrade] = useState<boolean | null>(null);
  const [isSold, setIsSold] = useState(false);
  const [soldOn, setSoldOn] = useState(localISODate(new Date()));
  const [soldFor, setSoldFor] = useState("");
  const [sbcState, setSbc] = useState<boolean | null>(null);
  // A person is never a small business corporation (extra 4).
  const sbc = personal ? false : sbcState;
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if ((!company && !personal) || !id) return;
    (company ? assetService.list(company.id) : assetService.listPersonal(userId!)).then((l) => {
      const a = l.find((x) => x.id === id);
      if (!a) return;
      setExisting(a);
      setBusinessUse(String(Math.round(a.business_use * 100)));
      setFromExpense(a.expense_id ?? null);
      setCls(a.asset_class);
      setName(a.name);
      setCost(String(a.cost));
      setInUseOn(a.in_use_on);
      setLife(a.useful_life_years ? String(a.useful_life_years) : "");
      setNewAndUnused(a.method === "s12c_used" ? false : a.method === "s12c_new" ? true : null);
      setSmallSolar(a.asset_class === "renewable" ? a.method === "full" : null);
      if (a.asset_class === "sez_building") {
        setSezZone(a.sez_zone);
        setSezQualifies(true);
      }
      if (a.asset_class === "udz_building") {
        setUdzKind(a.udz_kind ?? "new");
        setUdzDeveloper(a.cost_share < 1);
        setUdzOwnTrade(true);
      }
      if (a.sold_on) {
        setIsSold(true);
        setSoldOn(a.sold_on);
        setSoldFor(a.sold_for != null ? String(a.sold_for) : "");
      }
    }).catch(() => {});
  }, [company, personal, userId, id]);

  // Extra 4: personal VAT status, and a new asset started from an expense.
  useEffect(() => {
    if (!personal) return;
    let live = true;
    profileService.getProfile(userId!).then(async (p) => {
      const vat = p?.vat_registered ?? false;
      if (!live) return;
      setVatRegistered(vat);
      if (!expenseId || id) return;
      const e = await expenseService.getExpenseById(expenseId);
      if (!live) return;
      setFromExpense(e.id);
      setName(e.vendor ?? "");
      setCost(String(Math.round(deductibleBase(e, vat) * 100) / 100));
      if (e.expense_date) setInUseOn(e.expense_date.slice(0, 10));
    }).catch(() => {});
    return () => { live = false; };
  }, [personal, userId, expenseId, id]);

  // The small business check decides how small business and manufacturing
  // assets are claimed. Same income figure as company Home.
  useEffect(() => {
    if (!company || !userId) return;
    const year = companyYearForLabel(company.year_end_month, taxYear);
    companyTaxService
      .yearTotals(userId, company, year)
      .then((t) => setSbc(sbcResult(company, t.income).status === "may_qualify"))
      .catch(() => setSbc(sbcResult(company, 0).status === "may_qualify"));
  }, [company, userId, taxYear]);

  if (!company && !personal) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <MXHeader title="Add an asset" showBack onBack={() => safeBack(router)} />
      </SafeAreaView>
    );
  }
  const yearEndMonth = company ? company.year_end_month : PERSONAL_YEAR_END_MONTH;
  const vat = company ? !!company.vat_number : vatRegistered;
  const who = company ? "the company" : "you";
  const classOrder = company ? CLASS_ORDER : PERSONAL_CLASS_ORDER;

  // ── Choose asset class ──
  if (!cls) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Add an asset" showBack onBack={() => safeBack(router)} />
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>Asset class</Text>
          {classOrder.map((c) => (
            <OptionRow
              key={c}
              option={{ value: c, title: ASSET_CLASSES[c].title, sub: ASSET_CLASSES[c].line }}
              selected={false}
              onPress={() => setCls(c)}
            />
          ))}
          <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 6, lineHeight: 18 }}>
            Each class shows its rule, the SARS source and the date we checked it.
          </Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const info = ASSET_CLASSES[cls];
  const costValue = Number(cost);
  // A saved asset keeps its method unless its class or answers change.
  const fresh: AllowanceMethod = allowanceMethod(cls, {
    sbc: !!sbc,
    newAndUnused: newAndUnused ?? true,
    smallSolar: !!smallSolar,
    udzKind: udzKind ?? "new",
  });
  const keepSaved =
    existing &&
    existing.asset_class === cls &&
    (cls !== "manufacturing" || newAndUnused == null || (existing.method === "s12c_used") === !newAndUnused || existing.method === "full") &&
    (cls !== "renewable" || (existing.method === "full") === !!smallSolar) &&
    (cls !== "udz_building" || existing.udz_kind === udzKind);
  const method: AllowanceMethod = keepSaved ? existing!.method : fresh;
  const lifeValue = Number(life);
  const costShare = cls === "udz_building" && udzDeveloper && udzKind ? udzDeveloperShare(udzKind) : 1;
  const reason =
    personal
      ? cls === "udz_building"
        ? `The building must be in use by ${fmtDay(UDZ_IN_USE_BY)}.${cls === "udz_building" && udzDeveloper && udzKind ? ` Bought from a developer, so on ${Math.round(udzDeveloperShare(udzKind) * 100)}% of the price.` : ""}`
        : null
      : cls === "small_business" || cls === "manufacturing"
      ? sbc
        ? "Because the company may count as a small business."
        : "Because the company doesn't count as a small business, or the check isn't finished."
      : cls === "sez_building"
        ? `Only for qualifying companies in an approved zone. Nothing is claimed for tax years starting on or after ${fmtDay(SEZ_ALLOWANCE_ENDS)}.`
        : cls === "udz_building"
          ? `The building must be in use by ${fmtDay(UDZ_IN_USE_BY)}.${costShare < 1 ? ` Bought from a developer, so on ${Math.round(costShare * 100)}% of the price.` : ""}`
          : null;

  const costOk = Number.isFinite(costValue) && costValue > 0 && costValue <= 9_999_999_999.99;
  const lowValueOk = cls !== "low_value" || costValue < LOW_VALUE_LIMIT;
  const lifeOk = !needsUsefulLife(method) || (Number.isInteger(lifeValue) && lifeValue >= 1 && lifeValue <= 50);
  const soldOk = !isSold || (soldFor !== "" && Number(soldFor) >= 0 && soldOn >= inUseOn);
  const answered = (cls !== "manufacturing" || !!sbc || newAndUnused != null) && (cls !== "renewable" || smallSolar != null);
  // SARS limits on zone buildings: anything that rules the class out blocks Save.
  const sezBlock =
    cls !== "sez_building"
      ? null
      : sezZone === "other"
        ? "Only zones the Minister has approved count. Atlantis, Nkomazi, OR Tambo and Musina-Makhado are not approved yet. Add it as a commercial building instead."
        : sezQualifies === false
          ? "The building has to be new and unused, owned by the company and more than half used for its trade in the zone. Add it as a commercial building instead."
          : null;
  const sezAnswered = cls !== "sez_building" || (!!sezZone && sezZone !== "other" && sezQualifies === true);
  const udzBlock =
    cls !== "udz_building"
      ? null
      : udzOwnTrade === false
        ? (company ? "The company has to own the building and use it only for its trade." : "You have to own the building and use it only for your trade.")
        : inUseOn > UDZ_IN_USE_BY
          ? "The building has to be in use by 31 March 2030."
          : null;
  const udzAnswered = cls !== "udz_building" || (!!udzKind && udzDeveloper != null && udzOwnTrade === true);
  const useError = personal ? businessUseError(businessUse) : null;
  const canSave =
    !useError &&
    name.trim().length > 0 && costOk && lowValueOk && lifeOk && soldOk && answered && sbc != null && !saving &&
    sezAnswered && !sezBlock && udzAnswered && !udzBlock;

  const save = async () => {
    setSaving(true);
    const fields = {
      name,
      asset_class: cls,
      method,
      cost: costValue,
      in_use_on: inUseOn,
      useful_life_years: needsUsefulLife(method) ? lifeValue : null,
      sold_on: isSold ? soldOn : null,
      sold_for: isSold ? Number(soldFor) : null,
      cost_share: costShare,
      udz_kind: cls === "udz_building" ? udzKind : null,
      sez_zone: cls === "sez_building" ? sezZone : null,
      ...(personal ? { business_use: Number(businessUse) / 100, expense_id: fromExpense } : {}),
    };
    try {
      const owner = company ? company.id : personalOwner(userId!);
      const saved = existing
        ? await assetService.update(owner, existing.id, fields)
        : company
          ? await assetService.add(company.id, fields)
          : await assetService.addPersonal(userId!, fields);
      const year = companyYearForLabel(yearEndMonth, taxYear);
      const y = company ? assetYear(saved, yearEndMonth, year) : personalAssetYear(saved, year);
      const line =
        method === "full"
          ? "Its cost is claimed in full."
          : method === "s12e_50_30_20" || method === "s12b_50_30_20"
            ? "Its cost is spread over three years."
            : `${rand(y.allowance)} of it can be claimed this year.`;
      showNotice({ title: isSold ? "Saved. The sale is in this year's figures." : `Saved. ${line}`, tone: "success" });
      safeBack(router, "/assets");
    } catch {
      showNotice({ title: "Couldn't save it", message: "Please check your internet connection and try again.", tone: "problem" });
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    showNotice({
      title: `Delete ${existing?.name}?`,
      message: company
        ? "It comes off the list and out of the company tax estimate."
        : fromExpense
          ? "It comes off the list and out of your tax estimate. The expense it came from is claimed in full again."
          : "It comes off the list and out of your tax estimate.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: async () => {
        try {
          await assetService.remove(company ? company.id : personalOwner(userId!), existing!.id);
          safeBack(router, "/assets");
        } catch {
          showNotice({ title: "Couldn't delete it", message: "Please try again.", tone: "problem" });
        }
      },
    });

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader
        title={existing ? existing.name : "Add an asset"}
        showBack
        onBack={() => (existing ? safeBack(router) : setCls(null))}
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }} keyboardShouldPersistTaps="handled">
        <TextField label="What is it?" value={name} onChange={setName} placeholder="Laptop" maxLength={120} autoCapitalize="words" />
        <TextField
          label="What it cost"
          hint={
            cls === "low_value" && costOk && !lowValueOk
              ? undefined
              : cls === "sez_building" || cls === "udz_building"
                ? `Leave out the cost of the land.${vat ? " Without the VAT you claim back." : ""}`
                : vat
                  ? "Without the VAT you claim back."
                  : undefined
          }
          error={cls === "low_value" && costOk && !lowValueOk ? "Low-value items cost less than R7,000. Pick another class for this one." : null}
          value={cost}
          onChange={(t) => setCost(money(t))}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <DateRow label="Date first used for work" value={inUseOn} onChange={setInUseOn} />
        <View style={{ height: space.md }} />
        <OptionRow option={{ value: cls, title: "Asset class", sub: info.title }} selected onPress={() => !existing && setCls(null)} />

        {cls === "manufacturing" && sbc === false && (
          <Question title={company ? "Was it new when the company bought it?" : "Was it new when you bought it?"} value={newAndUnused} onChange={setNewAndUnused} />
        )}
        {cls === "renewable" && (
          <Question title="Is it solar power of 1 MW or less?" value={smallSolar} onChange={setSmallSolar} />
        )}
        {cls === "sez_building" && (
          <>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginTop: space.sm, marginBottom: 8 }}>Which zone is it in?</Text>
            {[...APPROVED_SEZ, "other"].map((z) => (
              <OptionRow
                key={z}
                option={{ value: z, title: z === "other" ? "Another zone" : z, sub: z === "other" ? "Atlantis, Nkomazi, OR Tambo, Musina-Makhado or elsewhere" : undefined }}
                selected={sezZone === z}
                onPress={() => setSezZone(z)}
              />
            ))}
            <Question
              title="Was it new and unused, and does the company use more than half of it for its trade in the zone?"
              value={sezQualifies}
              onChange={setSezQualifies}
            />
            {sezBlock && <Text style={{ fontSize: 13, color: colour.danger, marginBottom: space.md, lineHeight: 19 }}>{sezBlock}</Text>}
          </>
        )}
        {cls === "udz_building" && (
          <>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginTop: space.sm, marginBottom: 8 }}>What kind of building work?</Text>
            {UDZ_KINDS.map((k) => (
              <OptionRow key={k.value} option={k} selected={udzKind === k.value} onPress={() => setUdzKind(k.value)} />
            ))}
            <Question title={`Did ${who} buy it from a developer?`} value={udzDeveloper} onChange={setUdzDeveloper} />
            <Question title={company ? "Does the company own it and use it only for its trade?" : "Do you own it and use it only for your trade?"} value={udzOwnTrade} onChange={setUdzOwnTrade} />
            {udzBlock && <Text style={{ fontSize: 13, color: colour.danger, marginBottom: space.md, lineHeight: 19 }}>{udzBlock}</Text>}
          </>
        )}
        {needsUsefulLife(method) && (
          <TextField
            label="How many years will it last?"
            hint="Its useful life. SARS lists the usual number of years for most things in its wear and tear guide, for example 3 for a computer."
            value={life}
            onChange={(t) => setLife(t.replace(/[^0-9]/g, ""))}
            keyboardType="number-pad"
            placeholder="Years"
            maxLength={2}
          />
        )}

        {personal && (
          <>
            <TextField
              label="How much of the time is it used for work? (%)"
              hint={fromExpense ? "Only the work share is claimed. If the expense already has a work share, leave this at 100." : "Only the work share is claimed. 100 if you use it only for work."}
              error={businessUse ? useError : null}
              value={businessUse}
              onChange={(t) => setBusinessUse(t.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              placeholder="100"
              maxLength={3}
            />
            {fromExpense && (
              <Text style={{ fontSize: 13, color: colour.textSub, marginBottom: space.md, lineHeight: 19 }}>
                Added from an expense. That expense is now claimed here, bit by bit, instead of in full.
              </Text>
            )}
          </>
        )}

        <Card>
          <Text style={{ fontSize: 13, color: colour.textSub }}>How we claim it</Text>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text, marginTop: 4 }}>
            {sbc == null ? "Checking..." : methodLine(method, needsUsefulLife(method) ? lifeValue || null : null)}
          </Text>
          {reason && sbc != null && <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 6, lineHeight: 19 }}>{reason}</Text>}
          {info.checked ? (
            <SourceLine source={info.source} checked={info.checked} />
          ) : (
            <Text style={{ fontSize: 12, color: colour.textSub, marginTop: space.md, lineHeight: 17 }}>
              Source: {info.source} · To be confirmed with SARS
            </Text>
          )}
        </Card>

        {existing && (
          <>
            <OptionRow
              option={{ value: "sold", title: company ? "The company sold it" : "You sold it", sub: "What it sold for counts in this year's figures" }}
              selected={isSold}
              onPress={() => setIsSold((v) => !v)}
            />
            {isSold && (
              <>
                <DateRow label="Date sold" value={soldOn} onChange={setSoldOn} />
                <View style={{ height: space.md }} />
                <TextField label="Sold for" value={soldFor} onChange={(t) => setSoldFor(money(t))} keyboardType="decimal-pad" placeholder="0" />
              </>
            )}
          </>
        )}

        <PrimaryButton label={saving ? "Saving..." : "Save"} onPress={save} disabled={!canSave} />
        {existing && <SecondaryButton label="Delete" onPress={remove} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function Question({ title, value, onChange }: { title: string; value: boolean | null; onChange: (v: boolean) => void }) {
  return (
    <View style={{ marginTop: space.sm, marginBottom: space.sm }}>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginBottom: 8 }}>{title}</Text>
      {YES_NO.map((o) => (
        <OptionRow key={String(o.value)} option={o} selected={value === o.value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}
