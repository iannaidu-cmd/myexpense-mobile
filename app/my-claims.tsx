// Phase 2, D4 and D6 for staff: every claim the person sent to their
// company, and any saved on the phone while offline. Opens from the
// "Company claims" card on Home.
import { Card } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { StatusText, cardStyle, randCents, shortDate } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { safeBack } from "@/lib/navigation";
import { teamService, type Claim } from "@/services/teamService";
import { useAuthStore } from "@/stores/authStore";
import { useTeam } from "@/stores/teamStore";
import { colour, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function MyClaimsScreen() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  const { membership, queue } = useTeam();
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let live = true;
      teamService
        .myClaims(userId)
        .then((c) => { if (live) { setClaims(c); setFailed(false); } })
        .catch(() => live && setFailed(true));
      return () => { live = false; };
    }, [userId]),
  );

  const owed = (claims ?? []).filter((c) => c.status === "waiting" || c.status === "approved");
  const owedTotal = owed.reduce((s, c) => s + c.amount, 0);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Company claims" subtitle={membership?.company_name} showBack onBack={() => safeBack(router)} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {owed.length > 0 && (
          <Card>
            <Text style={{ fontSize: 13, color: colour.textSub, fontWeight: "600" }}>Still to be paid back</Text>
            <Text style={{ fontSize: 26, fontWeight: "800", color: colour.text, marginTop: 4 }}>{randCents(owedTotal)}</Text>
          </Card>
        )}

        {queue.length > 0 && (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Waiting to send</Text>
            <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2, lineHeight: 18 }}>
              {`${queue.length} saved on your phone. We send ${queue.length === 1 ? "it" : "them"} as soon as you are back online.`}
            </Text>
            {queue.map((q) => (
              <View key={q.clientId} style={{ flexDirection: "row", paddingTop: 10 }}>
                <Text style={{ flex: 1, fontSize: 14, color: colour.text }} numberOfLines={1}>{q.description}</Text>
                {q.amount != null && <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }}>{randCents(q.amount)}</Text>}
              </View>
            ))}
          </Card>
        )}

        {claims == null && !failed ? (
          <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />
        ) : failed && claims == null ? (
          <Card>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>Couldn't load your claims</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4 }}>Please check your internet connection and try again.</Text>
          </Card>
        ) : (claims ?? []).length === 0 && queue.length === 0 ? (
          <Card>
            <Text style={{ fontSize: 16, fontWeight: "800", color: colour.text }}>No claims yet</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 4, lineHeight: 19 }}>
              Open a slip or a trip and tap Claim from my company to send it.
            </Text>
          </Card>
        ) : (claims ?? []).length > 0 ? (
          <View style={[cardStyle, { paddingHorizontal: 14 }]}>
            {(claims ?? []).map((c, i, arr) => (
              <TouchableOpacity
                key={c.id}
                activeOpacity={0.8}
                onPress={() => router.push({ pathname: "/claim-detail", params: { id: c.id } } as any)}
                style={{
                  flexDirection: "row", alignItems: "center", paddingVertical: 13,
                  borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderBottomColor: colour.borderLight,
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }} numberOfLines={1}>
                    {c.kind === "trip" ? `Trip: ${c.description}` : c.description}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: colour.textSub }}>{shortDate(c.claim_date)}</Text>
                </View>
                <View style={{ alignItems: "flex-end", marginRight: 8 }}>
                  <Text style={{ fontSize: 15, fontWeight: "800", color: colour.text }}>{randCents(c.amount)}</Text>
                  <StatusText status={c.status} />
                </View>
                <IconSymbol name="chevron.right" size={14} color={colour.textHint} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
