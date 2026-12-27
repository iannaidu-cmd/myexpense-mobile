// Phase 2, D3: an invite to join a company. Opens by itself the first time
// an invite is seen (components/TeamHome.tsx) and from the card on Home.
// What the company will and won't see, then Accept or Decline. Someone
// already in another company is asked to leave it first: one company at a
// time.
import { Card, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { CheckLine, SectionLabel } from "@/components/TeamUi";
import { safeBack } from "@/lib/navigation";
import { TEAM_ERRORS, teamErrorCode, teamService } from "@/services/teamService";
import { useTeam, useTeamStore } from "@/stores/teamStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function InviteAcceptScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { invites, membership, loadedFor } = useTeam();
  const load = useTeamStore((s) => s.load);
  const invite = invites.find((i) => i.id === id) ?? invites[0] ?? null;
  const [busy, setBusy] = useState(false);
  const [askLeave, setAskLeave] = useState(false);

  const header = <MXHeader title="Company invite" showBack onBack={() => safeBack(router)} />;

  if (!loadedFor) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
      </SafeAreaView>
    );
  }

  if (!invite) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <ScrollView contentContainerStyle={{ padding: space.lg }}>
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>This invite is no longer open</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>
              The company may have cancelled it. Ask them to invite you again.
            </Text>
          </Card>
          <PrimaryButton label="Done" onPress={() => safeBack(router)} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const otherCompany = membership && membership.company_id !== invite.company_id ? membership : null;

  const accept = async () => {
    if (otherCompany) return setAskLeave(true);
    setBusy(true);
    try {
      await teamService.accept(invite.id);
      await load(true);
      showNotice({ title: `You joined ${invite.company_name}.`, tone: "success" });
      safeBack(router);
    } catch (e) {
      const code = teamErrorCode(e);
      if (code === "in_other_company") {
        await load(true);
        setAskLeave(true);
      } else {
        showNotice({
          title: code ? TEAM_ERRORS[code]! : "Couldn't accept the invite",
          message: code ? undefined : "Please check your internet connection and try again.",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    try {
      await teamService.decline(invite.id);
      await load(true);
      showNotice({ title: `You declined the invite from ${invite.company_name}.` });
      safeBack(router);
    } catch {
      showNotice({ title: "Couldn't decline the invite", message: "Please check your internet connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  const leaveOther = async () => {
    if (!otherCompany) return;
    setBusy(true);
    try {
      await teamService.leave(otherCompany.company_id);
      await load(true);
      setAskLeave(false);
      showNotice({ title: `You left ${otherCompany.company_name}.`, message: `You can now accept the invite from ${invite.company_name}.` });
    } catch {
      showNotice({ title: "Couldn't leave the company", message: "Please check your internet connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  if (askLeave && otherCompany) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        {header}
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <Card>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub }}>Already in a company</Text>
            <Text style={{ fontSize: 21, fontWeight: "800", color: colour.text, marginTop: 8, letterSpacing: -0.3 }}>
              {`You are already part of ${otherCompany.company_name}`}
            </Text>
            <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
              {`You can only be in one company at a time. Leave ${otherCompany.company_name} first, then accept this invite.`}
            </Text>
          </Card>
          <PrimaryButton label={busy ? "Leaving..." : `Leave ${otherCompany.company_name}`} onPress={leaveOther} disabled={busy} />
          <SecondaryButton label="Not now" onPress={() => setAskLeave(false)} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Text style={{ fontSize: 23, fontWeight: "800", color: colour.text, letterSpacing: -0.4 }}>
          {`${invite.company_name} invited you`}
        </Text>
        <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 6, lineHeight: 21 }}>
          {`${(invite.inviter_name ?? "").trim() || "The owner"} wants you on the team${invite.role === "admin" ? " as an admin, to also approve and pay back claims" : ""}.`}
        </Text>

        <SectionLabel>The company will see</SectionLabel>
        <Card>
          <CheckLine ok text="Claims you send them" />
          <CheckLine ok text="Your trip log, only if you choose to share it" />
        </Card>
        <SectionLabel>The company will not see</SectionLabel>
        <Card>
          <CheckLine ok={false} text="Your personal records stay private" />
        </Card>

        <PrimaryButton label={busy ? "Please wait..." : "Accept"} onPress={accept} disabled={busy} />
        <SecondaryButton label="Decline" onPress={() => !busy && decline()} />
      </ScrollView>
    </SafeAreaView>
  );
}
