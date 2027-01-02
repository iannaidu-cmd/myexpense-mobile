// Building blocks for the Phase 2 team and claims screens (D1 to D8). Same
// look as components/EmployeeUi.tsx and CompanyUi.tsx: white cards on the
// cream page, one primary pill, bottom sheets.
import type { ClaimStatus } from "@/services/teamService";
import { colour, radius, space } from "@/tokens";
import React from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

export const personInitials = (name: string | null | undefined, email?: string | null) => {
  const n = (name ?? "").trim();
  if (n) return n.split(/\s+/).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (email ?? "?")[0]!.toUpperCase();
};

export const personName = (name: string | null | undefined, email?: string | null) =>
  (name ?? "").trim() || email || "Someone";

export const firstName = (name: string | null | undefined, email?: string | null) =>
  (name ?? "").trim().split(/\s+/)[0] || email || "them";

export const shortDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-ZA", { day: "numeric", month: "short" }) : "";

export const longDate = (d: string | null | undefined) =>
  d
    ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })
    : "";

/** "2 days ago", "today", for invites. */
export function daysAgo(d: string): string {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** R with cents, for claims (they are paid back to the cent). */
export const randCents = (n: number) =>
  `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Avatar({ label, size = 40, dark }: { label: string; size?: number; dark?: boolean }) {
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: dark ? colour.noir : colour.primary,
      alignItems: "center", justifyContent: "center",
    }}>
      <Text style={{ color: colour.white, fontWeight: "800", fontSize: size * 0.36 }}>{label}</Text>
    </View>
  );
}

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  waiting: "Waiting",
  approved: "Approved",
  paid: "Paid",
  rejected: "Rejected",
};

const STATUS_COLOUR: Record<ClaimStatus, string> = {
  waiting: colour.statusDue,
  approved: colour.primary,
  paid: colour.statusGood,
  rejected: colour.danger,
};

export function StatusText({ status }: { status: ClaimStatus }) {
  return <Text style={{ fontSize: 12.5, fontWeight: "700", color: STATUS_COLOUR[status] }}>{STATUS_LABEL[status]}</Text>;
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginTop: space.md, marginBottom: 8 }}>
      {children}
    </Text>
  );
}

/** A bottom sheet with a title, an optional line under it, and its content. */
export function Sheet({
  visible, title, sub, onClose, children,
}: { visible: boolean; title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(15,15,30,0.45)", justifyContent: "flex-end" }}>
        <Pressable style={{ backgroundColor: colour.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "90%" }}>
          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["3xl"] }} keyboardShouldPersistTaps="handled">
            <Text style={{ fontSize: 19, fontWeight: "800", color: colour.text }}>{title}</Text>
            {sub ? <Text style={{ fontSize: 14, color: colour.textSub, marginTop: 6, lineHeight: 20 }}>{sub}</Text> : null}
            <View style={{ marginTop: space.md }}>{children}</View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A plain line with a tick or a cross in front, for what is and isn't shared. */
export function CheckLine({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 10, paddingVertical: 5 }}>
      <Text style={{ fontSize: 15, fontWeight: "800", color: ok ? colour.statusGood : colour.danger, width: 16 }}>
        {ok ? "✓" : "✕"}
      </Text>
      <Text style={{ flex: 1, fontSize: 14.5, color: colour.text, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

/** A label and value on one line, for claim and employee facts. */
export function FactRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight }}>
      <Text style={{ flex: 1, fontSize: 14, color: colour.textSub }}>{label}</Text>
      <Text style={{ fontSize: 14.5, fontWeight: "600", color: colour.text, flexShrink: 1, textAlign: "right", maxWidth: "65%" }}>
        {value}
      </Text>
    </View>
  );
}

export const cardStyle = {
  backgroundColor: colour.white,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colour.borderLight,
};
