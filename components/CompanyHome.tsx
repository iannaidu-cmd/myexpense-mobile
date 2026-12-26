// Phase 2, C2: the parts of Home that only a company owner sees. The hero
// and the Add income, Add expense and Scan a receipt shortcuts are Home's own
// (app/(tabs)/index.tsx); this file has the workspace switcher in the header
// and the company cards under the shortcuts.
import { HomeTile } from "@/components/HomeTile";
import { IconSymbol } from "@/components/ui/icon-symbol";
import type { SbcResult } from "@/lib/companyTax";
import type { Company } from "@/services/companyService";
import { colour, radius, space } from "@/tokens";
import React from "react";
import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";

export const companyInitials = (name: string) =>
  name
    .replace(/\((pty)\)|ltd|cc\b/gi, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Header left side: the open workspace, tap to switch. */
export function WorkspaceButton({ company, onPress }: { company: Company | null; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityLabel="Switch between your company and personal profile"
      style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, marginRight: space.md }}
    >
      <View style={{
        width: 38, height: 38, borderRadius: 11, backgroundColor: company ? colour.primary : colour.brandTeal,
        alignItems: "center", justifyContent: "center",
      }}>
        <Text style={{ color: colour.white, fontWeight: "800", fontSize: 14 }}>
          {company ? companyInitials(company.name) : "Me"}
        </Text>
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "700", color: colour.text, letterSpacing: -0.3 }}>
          {company ? company.name : "My personal profile"}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 }}>
          <Text style={{ fontSize: 11.5, color: colour.textSub, fontWeight: "500" }}>{company ? "Company" : "Your own tax"}</Text>
          <IconSymbol name="chevron.down" size={11} color={colour.textSub} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

function SwitchRow({ title, sub, mark, markBg, on, onPress }: {
  title: string; sub: string; mark: string; markBg: string; on: boolean; onPress: () => void;
}) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }}>
      <View style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: markBg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: colour.white, fontWeight: "800", fontSize: 14 }}>{mark}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>{title}</Text>
        <Text style={{ fontSize: 12.5, color: colour.textSub }}>{sub}</Text>
      </View>
      {on && <IconSymbol name="checkmark" size={16} color={colour.primary} />}
    </TouchableOpacity>
  );
}

/** C2 Switcher open: each company, the personal profile, add another. */
export function WorkspaceSwitcher({
  visible, companies, activeId, onPick, onAdd, onClose,
}: {
  visible: boolean;
  companies: Company[];
  activeId: string | null;
  onPick: (companyId: string | null) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(15,15,30,0.45)", justifyContent: "flex-end" }}>
        <Pressable style={{ backgroundColor: colour.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.lg, paddingBottom: space["3xl"] }}>
          {companies.map((c) => (
            <SwitchRow
              key={c.id}
              title={c.name}
              sub="Company"
              mark={companyInitials(c.name)}
              markBg={colour.primary}
              on={activeId === c.id}
              onPress={() => onPick(c.id)}
            />
          ))}
          <SwitchRow title="My personal profile" sub="Your own tax" mark="Me" markBg={colour.brandTeal} on={activeId == null} onPress={() => onPick(null)} />
          <TouchableOpacity onPress={onAdd} activeOpacity={0.8} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colour.borderLight, marginTop: 4 }}>
            <View style={{ width: 38, height: 38, borderRadius: 11, borderWidth: 1.5, borderColor: colour.border, alignItems: "center", justifyContent: "center" }}>
              <IconSymbol name="plus" size={16} color={colour.text} />
            </View>
            <Text style={{ fontSize: 15.5, fontWeight: "700", color: colour.text }}>Add another company</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export const SBC_LINE: Record<SbcResult["status"], string> = {
  may_qualify: "May qualify",
  does_not_qualify: "Does not qualify",
  not_answered: "Answer 3 questions",
};

/** C2 cards under the shortcuts. Only cards for screens that exist; tax
 *  breaks, claims and SARS dates join in later parts. */
export function CompanyCards({
  sbc, vatRegistered, vatOwed, empty, onSbc, onVat, onDetails, onScan,
}: {
  sbc: SbcResult;
  vatRegistered: boolean;
  /** Output less input VAT this tax year; negative when SARS owes it. */
  vatOwed: number | null;
  empty: boolean;
  onSbc: () => void;
  onVat: () => void;
  onDetails: () => void;
  onScan: () => void;
}) {
  return (
    <View style={{ marginTop: 6 }}>
      {empty && (
        <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, padding: 18, marginBottom: 12 }}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Add your first expense or income</Text>
          <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
            Scan a receipt or add money the company earned. We do the sums.
          </Text>
          <TouchableOpacity onPress={onScan} activeOpacity={0.85} style={{ alignSelf: "flex-start", marginTop: 12, backgroundColor: colour.primary, borderRadius: radius.pill, paddingHorizontal: 18, height: 40, justifyContent: "center" }}>
            <Text style={{ color: colour.white, fontWeight: "600", fontSize: 14 }}>Scan receipt</Text>
          </TouchableOpacity>
        </View>
      )}
      <HomeTile icon="building.2.fill" tone="primary" title="Small business corporation" subtitle={SBC_LINE[sbc.status]} onPress={onSbc} />
      {vatRegistered && (
        <HomeTile
          icon="percent"
          tone="gold"
          title="VAT"
          subtitle={vatOwed == null || vatOwed >= 0 ? "VAT you owe SARS" : "SARS owes you VAT"}
          value={vatOwed == null ? undefined : `R ${Math.round(Math.abs(vatOwed)).toLocaleString("en-ZA")}`}
          onPress={onVat}
        />
      )}
      <HomeTile icon="doc.text.fill" tone="teal" title="Company details" subtitle="Numbers, year end, last year's loss" onPress={onDetails} />
    </View>
  );
}
