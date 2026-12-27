// Phase 2, D1: Team. The company's second tab. The owner, everyone on the
// team and open invites; the places the plan allows; Invite someone (D2).
// Tapping a person opens the member screen (team-member.tsx). The company's
// rate for work trips (D4) is set from here too.
import { companyInitials } from "@/components/CompanyHome";
import { Card, PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { Avatar, Sheet, cardStyle, daysAgo, personInitials, personName } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { PLAN_INFO, isCompanyPlan, type CompanyPlan } from "@/lib/companyPlans";
import { teamService, type Claim, type TeamMember } from "@/services/teamService";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const NEXT_PLAN: Record<CompanyPlan, CompanyPlan | null> = { starter: "growth", growth: "plus", plus: null };

function LinkRow({ title, sub, value, onPress }: { title: string; sub: string; value?: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={[cardStyle, { flexDirection: "row", alignItems: "center", padding: 16, marginBottom: 10 }]}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{title}</Text>
        <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>{sub}</Text>
      </View>
      {value ? <Text style={{ fontSize: 14.5, fontWeight: "700", color: colour.text, marginRight: 8 }}>{value}</Text> : null}
      <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
    </TouchableOpacity>
  );
}

export default function TeamScreen() {
  const router = useRouter();
  const company = useActiveCompany();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [plan, setPlan] = useState<CompanyPlan | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [failed, setFailed] = useState(false);
  const [fullSheet, setFullSheet] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!company) return;
      let live = true;
      Promise.all([
        teamService.team(company.id),
        teamService.planOf(company.id),
        teamService.companyClaims(company.id).catch(() => [] as Claim[]),
      ])
        .then(([t, p, c]) => {
          if (!live) return;
          setTeam(t);
          setPlan(isCompanyPlan(p) ? p : null);
          setClaims(c);
          setFailed(false);
        })
        .catch(() => live && setFailed(true));
      return () => { live = false; };
    }, [company]),
  );

  if (!company) {
    return (
      <View style={{ flex: 1, backgroundColor: colour.background }}>
        <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
          <MXHeader title="Team" />
        </SafeAreaView>
        <MXTabBar />
      </View>
    );
  }

  const people = team ?? [];
  const ownerRow = people.find((m) => m.role === "owner");
  const others = people.filter((m) => m.role !== "owner");
  const used = others.length + 1;
  const limit = plan ? PLAN_INFO[plan].people : 1;
  const full = used >= limit;
  const next = plan ? NEXT_PLAN[plan] : "starter";
  const hasClaims = plan === "growth" || plan === "plus";
  const waiting = claims.filter((c) => c.status === "waiting").length;

  const invite = () => {
    if (!plan) return router.push("/company-plans" as any);
    if (full) return setFullSheet(true);
    router.push("/invite-member" as any);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <MXHeader title="Team" />
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: space.md }}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colour.primary, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colour.white, fontWeight: "800", fontSize: 15 }}>{companyInitials(company.name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: colour.text }} numberOfLines={1}>{company.name}</Text>
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 1 }}>
                {team == null ? "Company" : plan ? `${used} of ${limit} people · ${PLAN_INFO[plan].name} plan` : "Company · no plan yet"}
              </Text>
            </View>
          </View>

          {team == null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}
          {failed && team == null && (
            <Card>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Couldn't load your team</Text>
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>Please check your internet connection and try again.</Text>
            </Card>
          )}

          {team != null && (
            <>
              <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar label={personInitials(ownerRow?.full_name, ownerRow?.email)} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>
                    {personName(ownerRow?.full_name, ownerRow?.email ?? "You")}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: colour.textSub }}>Owner · that is you</Text>
                </View>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: colour.statusGood }}>Active</Text>
              </Card>

              {others.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  activeOpacity={0.8}
                  onPress={() => router.push({ pathname: "/team-member", params: { id: m.id } } as any)}
                  style={[cardStyle, { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, marginBottom: 12 }]}
                >
                  <Avatar label={personInitials(m.full_name, m.email)} dark={m.status === "invited"} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }} numberOfLines={1}>
                      {personName(m.full_name, m.email)}
                    </Text>
                    <Text style={{ fontSize: 12.5, color: colour.textSub }}>
                      {m.role === "admin" ? "Admin" : "Staff"}
                      {m.status === "invited" ? ` · invited ${daysAgo(m.invited_at)}` : ""}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: m.status === "invited" ? colour.statusDue : colour.statusGood }}>
                    {m.status === "invited" ? "Invited" : "Active"}
                  </Text>
                  <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
                </TouchableOpacity>
              ))}

              {!plan ? (
                <Card>
                  <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Add people on a business plan</Text>
                  <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                    {`Starter covers ${PLAN_INFO.starter.people} people, Growth ${PLAN_INFO.growth.people} and Plus ${PLAN_INFO.plus.people}, you included.`}
                  </Text>
                  <PrimaryButton label="See plans" onPress={() => router.push("/company-plans" as any)} />
                </Card>
              ) : others.length === 0 ? (
                <Card>
                  <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>Invite your team to send you expense claims</Text>
                  <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                    Invite staff so they can log trips and send you their work costs.
                  </Text>
                  <PrimaryButton label="Invite someone" onPress={invite} />
                </Card>
              ) : full ? (
                <Card>
                  <Text style={{ fontSize: 14.5, color: colour.text, lineHeight: 20 }}>
                    {next
                      ? `All ${limit} places are used. Move to ${PLAN_INFO[next].name} to add more people.`
                      : `All ${limit} places are used.`}
                  </Text>
                  {next && (
                    <SecondaryButton
                      label={`See ${PLAN_INFO[next].name}`}
                      onPress={() => router.push({ pathname: "/company-plans", params: { plan: next } } as any)}
                    />
                  )}
                </Card>
              ) : (
                <PrimaryButton label="Invite someone" onPress={invite} />
              )}

              {hasClaims && (
                <View style={{ marginTop: space.lg }}>
                  <LinkRow
                    title="Claims to pay back"
                    sub={waiting === 0 ? "None waiting" : `${waiting} waiting for you`}
                    onPress={() => router.push("/claims-inbox" as any)}
                  />
                  <LinkRow
                    title="Rate for work trips"
                    sub="What the company pays back for each km"
                    value={company.trip_rate_per_km ? `R ${Number(company.trip_rate_per_km).toFixed(2)} a km` : "Not set"}
                    onPress={() => router.push({ pathname: "/company-details", params: { edit: "1" } } as any)}
                  />
                </View>
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
      <MXTabBar />

      <Sheet
        visible={fullSheet}
        title="Your team is full"
        sub={
          plan && next
            ? `${PLAN_INFO[plan].name} covers up to ${PLAN_INFO[plan].people} people. ${PLAN_INFO[next].name} covers up to ${PLAN_INFO[next].people}.`
            : `Your plan covers up to ${limit} people.`
        }
        onClose={() => setFullSheet(false)}
      >
        {next && (
          <PrimaryButton
            label={`Move to ${PLAN_INFO[next].name}`}
            onPress={() => {
              setFullSheet(false);
              router.push({ pathname: "/company-plans", params: { plan: next } } as any);
            }}
          />
        )}
        <SecondaryButton label="Not now" onPress={() => setFullSheet(false)} />
      </Sheet>
    </View>
  );
}
