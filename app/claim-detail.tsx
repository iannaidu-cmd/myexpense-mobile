// Phase 2, D6: one claim. The company's owner and admins see who sent it,
// the amount, date, note and slip, and approve, reject (with a reason) or
// mark it as paid. Paying adds it to the company's expenses (no VAT claimed).
// The person who sent it sees "My claim": where it is, or why it was
// rejected. Push notices open this screen (/claim-detail?id=).
import { Card, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Sheet, StatusText, FactRow, firstName, longDate, personName, randCents } from "@/components/TeamUi";
import { safeBack } from "@/lib/navigation";
import { TEAM_ERRORS, teamErrorCode, teamService, type Claim, type ClaimPerson } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { useTeam } from "@/stores/teamStore";
import { colour, radius, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator, Image, Modal, Pressable, ScrollView, StatusBar, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

function Step({ done, title, sub, last }: { done: boolean; title: string; sub?: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <View style={{ alignItems: "center" }}>
        <View style={{
          width: 14, height: 14, borderRadius: 7, marginTop: 3,
          backgroundColor: done ? colour.primary : colour.white, borderWidth: 2, borderColor: done ? colour.primary : colour.border,
        }} />
        {!last && <View style={{ width: 2, flex: 1, minHeight: 22, backgroundColor: done ? colour.primary : colour.borderLight }} />}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 14 }}>
        <Text style={{ fontSize: 15, fontWeight: done ? "700" : "500", color: done ? colour.text : colour.textSub }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 1 }}>{sub}</Text> : null}
      </View>
    </View>
  );
}

export default function ClaimDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  const { membership } = useTeam();
  const [claim, setClaim] = useState<Claim | null | undefined>(undefined);
  const [person, setPerson] = useState<ClaimPerson | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [slip, setSlip] = useState<string | null>(null);
  const [slipLoading, setSlipLoading] = useState(false);

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    if (!id) return;
    let live = true;
    teamService
      .claim(id)
      .then(async (c) => {
        if (!live) return;
        setClaim(c);
        if (c && c.user_id !== userId) {
          const people = await teamService.claimPeople(c.company_id).catch(() => []);
          if (live) setPerson(people.find((p) => p.user_id === c.user_id) ?? null);
        }
      })
      .catch(() => live && setClaim(null));
    return () => { live = false; };
  }, [id, userId, version]);

  const header = <MXHeader title={claim && claim.user_id === userId ? "My claim" : "Claim"} showBack onBack={() => safeBack(router)} />;

  if (claim === undefined) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
      </SafeAreaView>
    );
  }
  if (claim === null) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <View style={{ padding: space.lg }}>
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>We couldn't find this claim</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>Please check your internet connection and try again.</Text>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const mine = claim.user_id === userId;
  const who = personName(person?.full_name, person?.email);

  const decide = async (action: "approve" | "reject" | "pay") => {
    setBusy(true);
    try {
      await teamService.decide(claim.id, action, action === "reject" ? reason.trim() : undefined);
      setRejecting(false);
      showNotice({
        title:
          action === "approve"
            ? `Claim approved. ${firstName(person?.full_name, person?.email)} is told.`
            : action === "reject"
              ? "Claim rejected with your reason."
              : "Marked as paid.",
        message: action === "pay" ? "It is now one of the company's expenses." : undefined,
        tone: "success",
      });
      await load();
    } catch (e) {
      const code = teamErrorCode(e);
      showNotice({
        title: code ? TEAM_ERRORS[code]! : "Couldn't save that",
        message: code ? undefined : "Please check your internet connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const openSlip = async () => {
    setSlipLoading(true);
    try {
      const url = await teamService.slipUrl(claim.id);
      if (url) setSlip(url);
      else showNotice({ title: "No slip on this claim" });
    } catch {
      showNotice({ title: "Couldn't open the slip", message: "Please check your internet connection and try again." });
    } finally {
      setSlipLoading(false);
    }
  };

  const facts = (
    <Card style={{ paddingVertical: 4 }}>
      {!mine && <FactRow label="Who" value={who} />}
      <FactRow label="For" value={claim.kind === "trip" ? `Work trip: ${claim.description}` : claim.description} />
      {claim.kind === "trip" && claim.distance_km != null && claim.rate_per_km != null && (
        <FactRow
          label="Worked out"
          value={`${claim.distance_km.toLocaleString("en-ZA", { maximumFractionDigits: 1 })} km × R ${claim.rate_per_km.toFixed(2)}`}
        />
      )}
      <FactRow label="Amount" value={randCents(claim.amount)} />
      <FactRow label="Date" value={longDate(claim.claim_date)} />
      <FactRow label="Note" value={claim.note || "None"} last />
    </Card>
  );

  const slipButton = claim.storage_path ? (
    <TouchableOpacity onPress={openSlip} disabled={slipLoading} activeOpacity={0.8} style={{ alignItems: "center", paddingVertical: 12 }}>
      <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary }}>{slipLoading ? "Opening..." : "See the slip"}</Text>
    </TouchableOpacity>
  ) : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: space.md }}>
          <Text style={{ flex: 1, fontSize: 28, fontWeight: "800", color: colour.text }}>{randCents(claim.amount)}</Text>
          <StatusText status={claim.status} />
        </View>

        {mine ? (
          <>
            {claim.status === "rejected" ? (
              <Card>
                <Text style={{ fontSize: 13, fontWeight: "700", color: colour.danger }}>Rejected</Text>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginTop: 10 }}>Why it was rejected</Text>
                <Text style={{ fontSize: 14.5, color: colour.text, marginTop: 4, lineHeight: 21 }}>{claim.reason}</Text>
                <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 8 }}>
                  {`${membership?.company_id === claim.company_id ? membership.company_name : "The company"} · ${longDate(claim.decided_at)}`}
                </Text>
              </Card>
            ) : (
              <Card>
                <Step done title="Sent" sub={longDate(claim.created_at)} />
                <Step
                  done={claim.status === "approved" || claim.status === "paid"}
                  title={claim.decided_at ? "Approved" : "Waiting for approval"}
                  sub={claim.decided_at ? longDate(claim.decided_at) : undefined}
                />
                <Step
                  done={claim.status === "paid"}
                  title={claim.status === "paid" ? "Paid back" : "Waiting to be paid"}
                  sub={claim.paid_at ? longDate(claim.paid_at) : undefined}
                  last
                />
              </Card>
            )}
            {facts}
            {slipButton}
            <PrimaryButton label="Done" onPress={() => safeBack(router)} />
          </>
        ) : (
          <>
            {facts}
            {slipButton}
            {claim.status === "rejected" && (
              <Card>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Why it was rejected</Text>
                <Text style={{ fontSize: 14.5, color: colour.text, marginTop: 4, lineHeight: 21 }}>{claim.reason}</Text>
              </Card>
            )}
            {claim.status === "paid" && (
              <Text style={{ fontSize: 13.5, color: colour.textSub, lineHeight: 19, marginBottom: space.sm }}>
                {`Paid on ${longDate(claim.paid_at)}. It is in the company's expenses, with no VAT claimed on it.`}
              </Text>
            )}
            {claim.status === "waiting" && (
              <>
                <PrimaryButton label={busy ? "Saving..." : "Approve"} onPress={() => decide("approve")} disabled={busy} />
                <SecondaryButton label="Mark as paid" onPress={() => !busy && decide("pay")} />
                <TouchableOpacity onPress={() => setRejecting(true)} disabled={busy} style={{ alignItems: "center", paddingVertical: space.md }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.danger }}>Reject</Text>
                </TouchableOpacity>
              </>
            )}
            {claim.status === "approved" && (
              <PrimaryButton label={busy ? "Saving..." : "Mark as paid"} onPress={() => decide("pay")} disabled={busy} />
            )}
          </>
        )}
      </ScrollView>

      <Sheet
        visible={rejecting}
        title="Why are you rejecting it?"
        sub={`${firstName(person?.full_name, person?.email)} sees your reason, so they know what to fix.`}
        onClose={() => setRejecting(false)}
      >
        <TextInput
          value={reason}
          onChangeText={setReason}
          maxLength={500}
          multiline
          placeholder="For example, the slip is not readable"
          placeholderTextColor={colour.textHint}
          style={{
            minHeight: 90, borderRadius: radius.md, borderWidth: 1.5, borderColor: reason.trim() ? colour.primary : colour.border,
            padding: 12, fontSize: 15, color: colour.text, textAlignVertical: "top",
          }}
        />
        <PrimaryButton label={busy ? "Saving..." : "Reject claim"} onPress={() => decide("reject")} disabled={busy || !reason.trim()} />
        <SecondaryButton label="Cancel" onPress={() => setRejecting(false)} />
      </Sheet>

      <Modal visible={!!slip} transparent animationType="fade" onRequestClose={() => setSlip(null)}>
        <Pressable onPress={() => setSlip(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.9)", justifyContent: "center" }}>
          {slip && <Image source={{ uri: slip }} resizeMode="contain" style={{ width: "100%", height: "80%" }} />}
          <Text style={{ color: colour.white, textAlign: "center", marginTop: space.md, fontWeight: "600" }}>Tap to close</Text>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
