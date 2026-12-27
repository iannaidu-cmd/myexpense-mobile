// Phase 2, D5: Claims to pay back. For the company's owner (company open)
// and its admins (from their Me tab). Waiting, Approved, Paid and Rejected;
// tapping a claim opens it (claim-detail, D6).
import { Card } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { Avatar, StatusText, cardStyle, personInitials, personName, randCents, shortDate } from "@/components/TeamUi";
import { safeBack } from "@/lib/navigation";
import { teamService, type Claim, type ClaimPerson, type ClaimStatus } from "@/services/teamService";
import { useClaimsCompany } from "@/stores/teamStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const FILTERS: { value: ClaimStatus; label: string }[] = [
  { value: "waiting", label: "Waiting" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
];

const EMPTY: Record<ClaimStatus, string> = {
  waiting: "No claims waiting",
  approved: "No approved claims to pay",
  paid: "No paid claims yet",
  rejected: "No rejected claims",
};

export default function ClaimsInboxScreen() {
  const router = useRouter();
  const company = useClaimsCompany();
  const [filter, setFilter] = useState<ClaimStatus>("waiting");
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [people, setPeople] = useState<Record<string, ClaimPerson>>({});
  const [failed, setFailed] = useState(false);
  const companyId = company?.id;

  useFocusEffect(
    useCallback(() => {
      if (!companyId) return;
      let live = true;
      Promise.all([teamService.companyClaims(companyId), teamService.claimPeople(companyId)])
        .then(([c, p]) => {
          if (!live) return;
          setClaims(c);
          setPeople(Object.fromEntries(p.map((x) => [x.user_id, x])));
          setFailed(false);
        })
        .catch(() => live && setFailed(true));
      return () => { live = false; };
    }, [companyId]),
  );

  const shown = (claims ?? []).filter((c) => c.status === filter);
  const waiting = (claims ?? []).filter((c) => c.status === "waiting");
  const waitingTotal = waiting.reduce((s, c) => s + c.amount, 0);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Claims to pay back" subtitle={company?.name} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {waiting.length > 0 && (
          <View style={{ backgroundColor: colour.noir, borderRadius: radius.lg, padding: 18, marginBottom: space.md }}>
            <Text style={{ fontSize: 13, color: colour.onNoir2, fontWeight: "600" }}>Waiting for you</Text>
            <Text style={{ fontSize: 28, fontWeight: "800", color: colour.onNoir, marginTop: 4 }}>{randCents(waitingTotal)}</Text>
            <Text style={{ fontSize: 13, color: colour.onNoir2, marginTop: 2 }}>
              {`${waiting.length} ${waiting.length === 1 ? "claim" : "claims"} from your team`}
            </Text>
          </View>
        )}

        <View style={{ flexDirection: "row", gap: 8, marginBottom: space.md, flexWrap: "wrap" }}>
          {FILTERS.map((f) => {
            const on = f.value === filter;
            return (
              <TouchableOpacity
                key={f.value}
                onPress={() => setFilter(f.value)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={{
                  paddingHorizontal: 14, height: 36, borderRadius: radius.pill, justifyContent: "center",
                  borderWidth: 1.5, borderColor: on ? colour.primary : colour.border,
                  backgroundColor: on ? colour.primary : colour.white,
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: on ? colour.white : colour.text }}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {!company ? (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Only the company's owner and admins see claims</Text>
          </Card>
        ) : claims == null && !failed ? (
          <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
        ) : failed && claims == null ? (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Couldn't load claims</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>Please check your internet connection and try again.</Text>
          </Card>
        ) : shown.length === 0 ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>{EMPTY[filter]}</Text>
            {filter === "waiting" && (
              <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
                When your team sends you a work cost or trip to pay back, it shows up here.
              </Text>
            )}
          </Card>
        ) : (
          <View style={[cardStyle, { paddingHorizontal: 14 }]}>
            {shown.map((c, i) => {
              const who = people[c.user_id];
              return (
                <TouchableOpacity
                  key={c.id}
                  activeOpacity={0.8}
                  onPress={() => router.push({ pathname: "/claim-detail", params: { id: c.id } } as any)}
                  style={{
                    flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13,
                    borderBottomWidth: i === shown.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight,
                  }}
                >
                  <Avatar label={personInitials(who?.full_name, who?.email)} size={38} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }} numberOfLines={1}>
                      {personName(who?.full_name, who?.email)}
                    </Text>
                    <Text style={{ fontSize: 12.5, color: colour.textSub }} numberOfLines={1}>
                      {`${c.kind === "trip" ? "Trip" : c.description} · ${shortDate(c.claim_date)}`}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 15, fontWeight: "800", color: colour.text }}>{randCents(c.amount)}</Text>
                    <StatusText status={c.status} />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
