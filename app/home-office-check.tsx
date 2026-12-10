// Phase 2, B7: Working from home. SARS's test for an employee's home office
// (SARS "Home Office Expenses" filing season guide, 2025; FAQs Nov 2021):
//   1. more than half of the work is done in the home office (commission
//      earners: more than half is done away from an office the employer gives);
//   2. the space is set up for work and used only for work;
//   3. the employer allows them to work from home (SARS asks for a letter).
// All three: it goes on to the existing home office screen to work out the
// claim. Otherwise it says which one isn't met.
import { Card, OptionRow, PrimaryButton, SecondaryButton, YES_NO } from "@/components/EmployeeUi";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { safeBack } from "@/lib/navigation";
import { useTravelCheckStore } from "@/stores/travelCheckStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Answers = { mostWork: boolean | null; ownSpace: boolean | null; employerAgreed: boolean | null };

export default function HomeOfficeCheckScreen() {
  const router = useRouter();
  const { answers: travel, load } = useTravelCheckStore();
  useEffect(() => { load(); }, [load]);
  const commission = travel?.commissionOverHalf === true;

  const [a, setA] = useState<Answers>({ mostWork: null, ownSpace: null, employerAgreed: null });
  const [done, setDone] = useState(false);

  const questions: { key: keyof Answers; title: string; sub: string }[] = [
    commission
      ? { key: "mostWork", title: "You do more than half your work away from an office your employer gives you", sub: "For example at home or on the road." }
      : { key: "mostWork", title: "You do more than half your work at home", sub: "Count the work you do, not the hours you are online." },
    { key: "ownSpace", title: "You have a space used only for work", sub: "Set up for work and used for nothing else. A corner of a bedroom usually doesn't count." },
    { key: "employerAgreed", title: "Your employer agreed you work from home", sub: "SARS asks for a letter from your employer saying so." },
  ];

  const allAnswered = a.mostWork != null && a.ownSpace != null && a.employerAgreed != null;
  const qualifies = a.mostWork === true && a.ownSpace === true && a.employerAgreed === true;

  const reason = () => {
    if (a.mostWork === false) {
      return commission
        ? "More than half of your work needs to be done away from an office your employer gives you."
        : "More than half of your work needs to be done in your home office.";
    }
    if (a.ownSpace === false) return "The space needs to be set up for work and used only for work.";
    return "Your employer needs to ask you, or agree, that you work from home.";
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Working from home" showBack onBack={() => (done ? setDone(false) : safeBack(router))} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        {!done ? (
          <>
            {questions.map((q) => (
              <View key={q.key} style={{ marginBottom: space.lg }}>
                <Text style={{ fontSize: 16.5, fontWeight: "700", color: colour.text }}>{q.title}</Text>
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 4, marginBottom: 10, lineHeight: 18 }}>{q.sub}</Text>
                {YES_NO.map((o) => (
                  <OptionRow
                    key={String(o.value)}
                    option={o}
                    selected={a[q.key] === o.value}
                    onPress={() => setA({ ...a, [q.key]: o.value })}
                  />
                ))}
              </View>
            ))}
            <PrimaryButton label="See my result" disabled={!allAnswered} onPress={() => setDone(true)} />
          </>
        ) : (
          <>
            <Card style={{ padding: 20 }}>
              <View style={{
                alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4,
                backgroundColor: qualifies ? colour.brandTeal : colour.surface1,
              }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: colour.noir }}>
                  {qualifies ? "May qualify" : "Does not qualify"}
                </Text>
              </View>
              <Text style={{ fontSize: 22, fontWeight: "800", color: colour.text, marginTop: 12, letterSpacing: -0.4 }}>
                {qualifies ? "You may be able to claim working from home" : "You cannot claim working from home"}
              </Text>
              <Text style={{ fontSize: 14.5, color: colour.textSub, marginTop: 8, lineHeight: 21 }}>
                {qualifies
                  ? "You can claim the part of your home costs that matches the size of your work space. Keep your employer's letter and your bills for five years."
                  : reason()}
              </Text>
            </Card>
            {qualifies ? (
              <>
                <PrimaryButton label="Work out my home office" onPress={() => router.push("/home-office-setup" as any)} />
                <SecondaryButton label="Back" onPress={() => safeBack(router)} />
              </>
            ) : (
              <>
                <PrimaryButton label="Back" onPress={() => safeBack(router)} />
                <SecondaryButton label="Change my answers" onPress={() => setDone(false)} />
              </>
            )}
          </>
        )}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
