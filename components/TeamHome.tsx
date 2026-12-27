// Phase 2, part 4 on Home.
//
// MemberHome: for anyone not in a company workspace (employee,
// self-employed, or an owner in their personal profile). An invite card
// (D3, opens by itself the first time), Company claims for staff whose
// company plan includes claims, Claims to pay back for admins, and the
// trip log sharing question (D8), asked once after joining.
//
// CompanyTeamTiles: on company Home. Team, Claims to pay back and the young
// staff incentive (both on Growth).
import { PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { HomeTile } from "@/components/HomeTile";
import { PlanTile } from "@/components/LockedFeature";
import { showNotice } from "@/components/NoticeHost";
import { CheckLine, Sheet, cardStyle, randCents } from "@/components/TeamUi";
import { isEnabled } from "@/lib/featureFlags";
import type { Company } from "@/services/companyService";
import { teamService } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { membershipHasClaims, useTeam } from "@/stores/teamStore";
import { colour, radius, space } from "@/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

const INVITE_SEEN_KEY = (id: string) => `@myexpense:invite_seen:${id}`;
const SHARE_ASKED_KEY = (memberId: string) => `@myexpense:logbook_share_asked:${memberId}`;

/** D8: Share your trip log with <company>? */
export function ShareTripLogSheet({
  visible, companyName, onClose,
}: { visible: boolean; companyName: string; onClose: () => void }) {
  const { setSharing } = useTeam();
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      await setSharing(true);
      showNotice({ title: `${companyName} can now see your trip log.`, tone: "success" });
      onClose();
    } catch {
      showNotice({ title: "Couldn't share your trip log", message: "Please check your internet connection and try again." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} title={`Share your trip log with ${companyName}?`} onClose={onClose}>
      <CheckLine ok text="They see your trip log only" />
      <CheckLine ok={false} text="Not your slips, pay or anything else" />
      <CheckLine ok text="You can stop sharing any time on the Me tab" />
      <PrimaryButton label={busy ? "Sharing..." : "Share my trip log"} onPress={share} disabled={busy} />
      <SecondaryButton label="Not now" onPress={onClose} />
    </Sheet>
  );
}

export function MemberHome() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  const { invites, membership, loadedFor, load } = useTeam();
  const [owed, setOwed] = useState<number | null>(null);
  const [askShare, setAskShare] = useState(false);
  const on = isEnabled("phase2_company");
  const invite = invites[0] ?? null;
  const claims = membershipHasClaims(membership);

  // New invites and memberships show without restarting the app.
  useFocusEffect(
    useCallback(() => {
      if (on && userId) load(true);
    }, [on, userId, load]),
  );

  // D3: open a new invite by itself, once.
  useEffect(() => {
    if (!on || !invite) return;
    AsyncStorage.getItem(INVITE_SEEN_KEY(invite.id)).then((seen) => {
      if (seen) return;
      AsyncStorage.setItem(INVITE_SEEN_KEY(invite.id), "1").catch(() => {});
      router.push({ pathname: "/invite-accept", params: { id: invite.id } } as any);
    }).catch(() => {});
  }, [on, invite, router]);

  // D8: ask once after joining, if they don't already share.
  useEffect(() => {
    if (!on || !membership || membership.shares_logbook) return;
    const key = SHARE_ASKED_KEY(membership.member_id);
    AsyncStorage.getItem(key).then((asked) => {
      if (asked) return;
      AsyncStorage.setItem(key, "1").catch(() => {});
      setAskShare(true);
    }).catch(() => {});
  }, [on, membership]);

  useFocusEffect(
    useCallback(() => {
      if (!on || !userId || !claims) return;
      teamService
        .myClaims(userId)
        .then((c) => setOwed(c.filter((x) => x.status === "waiting" || x.status === "approved").reduce((s, x) => s + x.amount, 0)))
        .catch(() => {});
    }, [on, userId, claims]),
  );

  if (!on || !loadedFor) return null;

  return (
    <View>
      {invite && (
        <View style={[cardStyle, { padding: 16, marginBottom: 10 }]}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>{`${invite.company_name} invited you`}</Text>
          <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
            {`${(invite.inviter_name ?? "").trim() || "The owner"} wants you on the team.`}
          </Text>
          <TouchableOpacity
            onPress={() => router.push({ pathname: "/invite-accept", params: { id: invite.id } } as any)}
            activeOpacity={0.85}
            style={{ alignSelf: "flex-start", marginTop: 12, backgroundColor: colour.primary, borderRadius: radius.pill, paddingHorizontal: 18, height: 40, justifyContent: "center" }}
          >
            <Text style={{ color: colour.white, fontWeight: "600", fontSize: 14 }}>See the invite</Text>
          </TouchableOpacity>
        </View>
      )}
      {membership && claims && (
        <HomeTile
          icon="building.2.fill"
          tone="primary"
          title="Company claims"
          subtitle={membership.company_name}
          value={owed ? randCents(owed) : undefined}
          onPress={() => router.push("/my-claims" as any)}
        />
      )}
      {membership?.role === "admin" && claims && (
        <HomeTile
          icon="tray.full.fill"
          tone="gold"
          title="Claims to pay back"
          subtitle={membership.company_name}
          onPress={() => router.push("/claims-inbox" as any)}
        />
      )}
      {membership && (
        <ShareTripLogSheet visible={askShare} companyName={membership.company_name} onClose={() => setAskShare(false)} />
      )}
      <View style={{ height: space.xs }} />
    </View>
  );
}

export function CompanyTeamTiles({ company }: { company: Company }) {
  const router = useRouter();
  const [waiting, setWaiting] = useState<{ count: number; total: number } | null>(null);
  const [people, setPeople] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      teamService.team(company.id).then((t) => live && setPeople(t.length)).catch(() => {});
      teamService
        .companyClaims(company.id)
        .then((c) => {
          if (!live) return;
          const w = c.filter((x) => x.status === "waiting");
          setWaiting({ count: w.length, total: w.reduce((s, x) => s + x.amount, 0) });
        })
        .catch(() => {});
      return () => { live = false; };
    }, [company.id]),
  );

  return (
    <View>
      <HomeTile
        icon="person.2.fill"
        tone="primary"
        title="Team"
        subtitle={people == null ? "Invite staff to send you claims" : people <= 1 ? "Just you so far" : `${people} people`}
        onPress={() => router.push("/team" as any)}
      />
      <PlanTile
        icon="tray.full.fill"
        tone="gold"
        title="Claims to pay back"
        subtitle={waiting && waiting.count > 0 ? `${waiting.count} waiting` : "None waiting"}
        need="growth"
        onOpen={() => router.push("/claims-inbox" as any)}
      />
      <PlanTile
        icon="graduationcap.fill"
        tone="teal"
        title="Young staff incentive"
        subtitle="Lower PAYE for staff aged 18 to 29"
        need="growth"
        onOpen={() => router.push("/eti-tracker" as any)}
      />
    </View>
  );
}
