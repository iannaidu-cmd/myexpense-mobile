// Phase 2, C10: Special economic zone check. Companies only. Which approved
// zone the company works from, and whether its type of work is allowed. The
// result never changes the tax estimate on Home: the accountant confirms the
// 15% rate on the ITR14. The answers are kept on the company (sez_check).
import { SourceLine, YesNoQuestion } from "@/components/CompanyUi";
import { Card, OptionRow, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet } from "@/components/TeamUi";
import { APPROVED_SEZ } from "@/lib/assets";
import { SEZ_CHECKED, SEZ_EXCLUDED_WORK, SEZ_GUIDE_URL, SEZ_SOURCE, sezResult, type SezResult } from "@/lib/companyChecks";
import { safeBack } from "@/lib/navigation";
import { useActiveCompany, useCompanyStore } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Linking, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Stage = "zone" | "work" | "result";

export default function SezCheckScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const update = useCompanyStore((s) => s.update);
  const [stage, setStage] = useState<Stage>("zone");
  const [zone, setZone] = useState<string | null | undefined>(undefined);
  const [work, setWork] = useState<boolean | null | undefined>(undefined);
  const [sheet, setSheet] = useState(false);
  const [result, setResult] = useState<SezResult | null>(null);
  const [saving, setSaving] = useState(false);

  const z = zone === undefined ? company?.sez_check?.zone ?? null : zone;
  const w = work === undefined ? company?.sez_check?.work_allowed ?? null : work;

  const shell = (body: React.ReactNode, onBack: () => void) => (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Special economic zone" showBack onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>{body}</ScrollView>
    </SafeAreaView>
  );

  if (!company) {
    return shell(
      <Text style={{ fontSize: 14.5, color: colour.textSub }}>Open a company to use this check.</Text>,
      () => safeBack(router),
    );
  }

  const save = async (check: { zone: string | null; work_allowed: boolean | null }) => {
    setSaving(true);
    try {
      await update(company.id, { sez_check: check });
      setResult(sezResult(check));
      setStage("result");
    } catch {
      showNotice({ title: "Couldn't save your answers", message: "Please check your internet connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  if (stage === "result" && result && result.status !== "not_answered") {
    const needed = result.status === "check_needed";
    return shell(
      <>
        <Card>
          <Text style={{ fontSize: 13, fontWeight: "700", color: needed ? colour.statusDue : colour.textSub }}>
            {needed ? "Check needed" : "Does not apply"}
          </Text>
          <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
            {needed ? "Ask your accountant about the zone rate" : "The zone rate does not apply"}
          </Text>
          <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
            {needed
              ? "Your accountant must confirm if the company can use the lower 15% rate. This is done on the company's tax return (ITR14)."
              : result.reason}
          </Text>
        </Card>
        {needed && (
          <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 20 }}>
            Your tax estimate on Home does not change. Customs and VAT relief in the zones is not covered here.
          </Text>
        )}
        <SourceLine source={SEZ_SOURCE} checked={SEZ_CHECKED} />
        <PrimaryButton label="Done" onPress={() => safeBack(router)} />
        {needed ? (
          <SecondaryButton label="Open the SARS guide" onPress={() => Linking.openURL(SEZ_GUIDE_URL)} />
        ) : (
          <SecondaryButton label="Change my answers" onPress={() => setStage("zone")} />
        )}
      </>,
      () => setStage(z === "none" ? "zone" : "work"),
    );
  }

  if (stage === "work") {
    return shell(
      <>
        <YesNoQuestion
          title="Is the company's type of work allowed in the zone?"
          sub="Some kinds of work cannot use the zone rate. Tap to see which."
          onSubPress={() => setSheet(true)}
          value={w}
          onChange={setWork}
        />
        <SecondaryButton label="See work that is not allowed" onPress={() => setSheet(true)} />
        <PrimaryButton
          label={saving ? "Saving..." : "See my result"}
          onPress={() => save({ zone: z, work_allowed: w })}
          disabled={saving || w == null}
        />
        <Sheet visible={sheet} title="Work that is not allowed" sub="A company that does this work cannot use the zone rate." onClose={() => setSheet(false)}>
          {SEZ_EXCLUDED_WORK.map((s) => (
            <Text key={s} style={{ fontSize: 14.5, color: colour.text, lineHeight: 21, paddingVertical: 6 }}>
              {s}
            </Text>
          ))}
          <SourceLine source={SEZ_SOURCE} checked={SEZ_CHECKED} />
        </Sheet>
      </>,
      () => setStage("zone"),
    );
  }

  return shell(
    <>
      <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, letterSpacing: -0.3, marginBottom: space.lg }}>
        Does the company work from a fixed address in one of these zones?
      </Text>
      {[...APPROVED_SEZ, "none"].map((v) => (
        <OptionRow
          key={v}
          option={{ value: v, title: v === "none" ? "None of these" : v }}
          selected={z === v}
          onPress={() => setZone(v)}
        />
      ))}
      <PrimaryButton
        label={saving ? "Saving..." : "Next"}
        onPress={() => (z === "none" ? save({ zone: "none", work_allowed: null }) : setStage("work"))}
        disabled={saving || z == null}
      />
    </>,
    () => safeBack(router),
  );
}
