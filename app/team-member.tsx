// Phase 2, D1 member screen: one person on the team, for the owner. Their
// role (Staff or Admin), their trip log while they share it (D8), the young
// staff incentive check (D7), and remove from the team (or cancel an invite).
// Removing someone never touches their own records.
import { Card, OptionRow, PrimaryButton, type Option } from "@/components/EmployeeUi";
import { UpgradeSheet } from "@/components/LockedFeature";
import { MXHeader } from "@/components/MXHeader";
import { showNotice } from "@/components/NoticeHost";
import { Avatar, SectionLabel, cardStyle, daysAgo, longDate, personInitials, personName, shortDate } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { isCompanyPlan, planIncludes, type CompanyPlan } from "@/lib/companyPlans";
import { safeBack } from "@/lib/navigation";
import { teamService, type SharedTrip, type TeamMember } from "@/services/teamService";
import { useActiveCompany } from "@/stores/companyStore";
import { colour, space } from "@/tokens";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const ROLES: Option<"staff" | "admin">[] = [
  { value: "staff", title: "Staff", sub: "Log trips and send their work costs to you" },
  { value: "admin", title: "Admin", sub: "Also approve and pay back claims" },
];

const TRIPS_SHOWN = 30;

export default function TeamMemberScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const company = useActiveCompany();
  const [member, setMember] = useState<TeamMember | null | undefined>(undefined);
  const [plan, setPlan] = useState<CompanyPlan | null>(null);
  const [trips, setTrips] = useState<SharedTrip[] | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [upgrade, setUpgrade] = useState(false);

  useEffect(() => {
    if (!company || !id) return;
    let live = true;
    Promise.all([teamService.team(company.id), teamService.planOf(company.id)])
      .then(([team, p]) => {
        if (!live) return;
        const m = team.find((t) => t.id === id) ?? null;
        setMember(m);
        setPlan(isCompanyPlan(p) ? p : null);
        if (m?.status === "active" && m.shares_logbook) {
          teamService.sharedTripLog(m.id).then((t) => live && setTrips(t)).catch(() => live && setTrips([]));
        }
      })
      .catch(() => live && setMember(null));
    return () => { live = false; };
  }, [company, id]);

  const changeRole = async (role: "staff" | "admin") => {
    if (!member || role === member.role) return;
    setSavingRole(true);
    try {
      await teamService.setRole(member.id, role);
      setMember({ ...member, role });
      showNotice({ title: role === "admin" ? "They can now approve and pay back claims." : "They are now Staff.", tone: "success" });
    } catch {
      showNotice({ title: "Couldn't change their role", message: "Please check your internet connection and try again." });
    } finally {
      setSavingRole(false);
    }
  };

  const remove = () => {
    if (!member) return;
    const invited = member.status === "invited";
    const who = personName(member.full_name, member.email);
    showNotice({
      title: invited ? "Cancel this invite?" : `Remove ${who} from the team?`,
      message: invited
        ? "They won't be able to join with this invite."
        : "They can no longer send claims, and you no longer see their trip log. Their own records stay theirs.",
      confirmLabel: invited ? "Cancel invite" : "Remove",
      cancelLabel: "Keep",
      destructive: true,
      onConfirm: async () => {
        try {
          await teamService.remove(member.id);
          showNotice({ title: invited ? "Invite cancelled." : `${who} is no longer on the team.`, tone: "success" });
          safeBack(router);
        } catch {
          showNotice({ title: "Couldn't do that just now", message: "Please check your internet connection and try again." });
        }
      },
    });
  };

  const header = <MXHeader title="Team member" showBack onBack={() => safeBack(router)} />;

  if (member === undefined) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
      </SafeAreaView>
    );
  }
  if (member === null) {
    return (
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
        {header}
        <View style={{ padding: space.lg }}>
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>This person is no longer on the team</Text>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const active = member.status === "active";
  const growth = planIncludes(plan, "growth");
  const totalKm = (trips ?? []).reduce((s, t) => s + (t.distance_km ?? 0), 0);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      {header}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar label={personInitials(member.full_name, member.email)} size={48} dark={!active} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: colour.text }}>{personName(member.full_name, member.email)}</Text>
            {member.email && member.full_name ? (
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 1 }}>{member.email}</Text>
            ) : null}
            <Text style={{ fontSize: 12.5, color: active ? colour.statusGood : colour.statusDue, fontWeight: "700", marginTop: 4 }}>
              {active ? `Joined ${longDate(member.joined_at)}` : `Invited ${daysAgo(member.invited_at)}`}
            </Text>
          </View>
        </Card>

        <SectionLabel>What can they do?</SectionLabel>
        {ROLES.map((o) => (
          <OptionRow
            key={o.value}
            option={o}
            selected={member.role === o.value}
            onPress={() => !savingRole && changeRole(o.value)}
          />
        ))}

        {active && (
          <>
            <SectionLabel>Trip log</SectionLabel>
            {!member.shares_logbook ? (
              <Card>
                <Text style={{ fontSize: 14.5, color: colour.text, lineHeight: 20 }}>
                  They haven't shared their trip log. They choose this on their Me tab.
                </Text>
              </Card>
            ) : trips == null ? (
              <ActivityIndicator color={colour.primary} />
            ) : trips.length === 0 ? (
              <Card>
                <Text style={{ fontSize: 14.5, color: colour.text }}>No trips logged yet.</Text>
              </Card>
            ) : (
              <View style={[cardStyle, { paddingHorizontal: 16, marginBottom: 12 }]}>
                <View style={{ flexDirection: "row", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colour.borderLight }}>
                  <Text style={{ flex: 1, fontSize: 14, color: colour.textSub }}>{trips.length > TRIPS_SHOWN ? `${trips.length} trips, latest ${TRIPS_SHOWN} below` : `${trips.length} trips`}</Text>
                  <Text style={{ fontSize: 14.5, fontWeight: "800", color: colour.text }}>
                    {`${Math.round(totalKm).toLocaleString("en-ZA")} km`}
                  </Text>
                </View>
                {trips.slice(0, TRIPS_SHOWN).map((t, i, arr) => (
                  <View key={t.id} style={{ flexDirection: "row", paddingVertical: 11, borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight }}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={{ fontSize: 14, fontWeight: "600", color: colour.text }} numberOfLines={1}>
                        {t.purpose || (t.end_address ? `Trip to ${t.end_address}` : "Work trip")}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: colour.textSub }}>{shortDate(t.trip_date)}</Text>
                    </View>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }}>
                      {`${(t.distance_km ?? 0).toLocaleString("en-ZA", { maximumFractionDigits: 1 })} km`}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        <SectionLabel>Young staff incentive</SectionLabel>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() =>
            growth
              ? router.push({ pathname: "/eti-employee", params: { member: member.id, name: member.full_name ?? "" } } as any)
              : setUpgrade(true)
          }
          style={[cardStyle, { flexDirection: "row", alignItems: "center", padding: 16, marginBottom: 12 }]}
        >
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Check if they qualify</Text>
            <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>For staff aged 18 to 29</Text>
          </View>
          {!growth && <Text style={{ fontSize: 13, fontWeight: "700", color: colour.textSub, marginRight: 8 }}>Growth</Text>}
          <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
        </TouchableOpacity>

        <TouchableOpacity onPress={remove} activeOpacity={0.8} style={{ alignItems: "center", paddingVertical: space.lg }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colour.danger }}>
            {active ? "Remove from team" : "Cancel invite"}
          </Text>
        </TouchableOpacity>
        <PrimaryButton label="Done" onPress={() => safeBack(router)} />
      </ScrollView>
      <UpgradeSheet visible={upgrade} need="growth" feature="Young staff incentive" onClose={() => setUpgrade(false)} />
    </SafeAreaView>
  );
}
