// Phase 2, D4: Claim from my company. On a personal slip (expense-detail) or
// a trip (mileage-trip-summary, mileage-trip-edit), for someone on a
// company's team whose plan includes claims. The staff member types nothing
// but an optional note: a slip's amount is the slip's, and a trip's is its
// km times the company's own rate, worked out by the database (send_claim).
// Offline, the claim is saved on the phone and sent when back online.
import { PrimaryButton, SecondaryButton } from "@/components/EmployeeUi";
import { showNotice } from "@/components/NoticeHost";
import { Sheet, StatusText, cardStyle, longDate, randCents } from "@/components/TeamUi";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { isEnabled } from "@/lib/featureFlags";
import { TEAM_ERRORS, teamErrorCode, teamService, type Claim } from "@/services/teamService";
import { membershipHasClaims, useTeam } from "@/stores/teamStore";
import { colour, radius, space } from "@/tokens";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";

export type ClaimRecord =
  | { kind: "expense"; expenseId: string; description: string; date: string; amount: number; hasSlip: boolean }
  | { kind: "trip"; tripId: string; description: string; date: string; km: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The button and its sheet. Renders nothing for someone who can't claim. */
export function ClaimFromCompany({ record }: { record: ClaimRecord }) {
  const router = useRouter();
  const { membership, tripRate, queue, sendClaim, loadedFor } = useTeam();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<"sent" | "queued" | null>(null);
  const [existing, setExisting] = useState<Claim | null | undefined>(undefined);

  const recordId = record.kind === "expense" ? record.expenseId : record.tripId;
  const canClaim = isEnabled("phase2_company") && membershipHasClaims(membership);

  const loadExisting = useCallback(() => {
    if (!canClaim) return;
    teamService
      .claimsFor(record.kind === "expense" ? { expenseId: recordId } : { tripId: recordId })
      .then((c) => setExisting(c.find((x) => x.status !== "rejected") ?? null))
      .catch(() => setExisting(null));
  }, [canClaim, record.kind, recordId]);

  useEffect(loadExisting, [loadExisting]);

  if (!canClaim || !loadedFor || existing === undefined) return null;

  const company = membership!.company_name;
  const queued = queue.some((q) => (record.kind === "expense" ? q.expenseId : q.tripId) === recordId);

  if (existing || queued) {
    return (
      <TouchableOpacity
        disabled={!existing}
        activeOpacity={0.8}
        onPress={() => existing && router.push({ pathname: "/claim-detail", params: { id: existing.id } } as any)}
        style={[cardStyle, { flexDirection: "row", alignItems: "center", padding: 16, marginBottom: space.md }]}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{`Claimed from ${company}`}</Text>
          <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 2 }}>
            {existing ? randCents(existing.amount) : "Waiting to send. Saved on your phone."}
          </Text>
        </View>
        {existing && <StatusText status={existing.status} />}
        {existing && <IconSymbol name="chevron.right" size={14} color={colour.textHint} style={{ marginLeft: 8 } as any} />}
      </TouchableOpacity>
    );
  }

  const noRate = record.kind === "trip" && !tripRate;
  const noKm = record.kind === "trip" && !(record.km > 0);
  const amount =
    record.kind === "expense" ? record.amount : tripRate && record.km > 0 ? round2(record.km * tripRate) : null;

  const send = async () => {
    setSending(true);
    try {
      const result = await sendClaim({
        expenseId: record.kind === "expense" ? record.expenseId : null,
        tripId: record.kind === "trip" ? record.tripId : null,
        note: note.trim(),
        description: record.description,
        amount,
      });
      setDone(result);
      if (result === "sent") loadExisting();
    } catch (e) {
      const code = teamErrorCode(e);
      showNotice({
        title: code ? TEAM_ERRORS[code]! : "Couldn't send the claim",
        message: code ? undefined : "Please try again.",
      });
    } finally {
      setSending(false);
    }
  };

  const close = () => {
    setOpen(false);
    setDone(null);
    setNote("");
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        activeOpacity={0.85}
        style={{
          height: 52, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colour.primary,
          backgroundColor: colour.white, alignItems: "center", justifyContent: "center", marginBottom: space.md,
        }}
      >
        <Text style={{ fontSize: 15, fontWeight: "600", color: colour.primary }}>Claim from my company</Text>
      </TouchableOpacity>

      <Sheet
        visible={open}
        title={
          done === "sent" ? `Sent to ${company}` : done === "queued" ? "Saved on your phone" : `Claim this from ${company}?`
        }
        sub={
          done === "sent"
            ? "We will let you know when it is approved and paid."
            : done === "queued"
              ? `You are offline. We will send it to ${company} as soon as you are back online.`
              : undefined
        }
        onClose={close}
      >
        {done ? (
          <>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.statusDue }}>
              {done === "sent" ? "Waiting" : "Waiting to send"}
            </Text>
            <PrimaryButton label="Done" onPress={close} />
          </>
        ) : (
          <>
            <View style={[cardStyle, { padding: 16 }]}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{record.description}</Text>
              <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 2 }}>
                {record.kind === "expense"
                  ? `${longDate(record.date)} · ${record.hasSlip ? "slip added" : "no slip"}`
                  : `${longDate(record.date)} · ${record.km.toLocaleString("en-ZA", { maximumFractionDigits: 1 })} km`}
              </Text>
              {record.kind === "trip" && tripRate && !noKm ? (
                <Text style={{ fontSize: 13, color: colour.textSub, marginTop: 8 }}>
                  {`${record.km.toLocaleString("en-ZA", { maximumFractionDigits: 1 })} km × R ${tripRate.toFixed(2)}, ${company}'s rate`}
                </Text>
              ) : null}
              {amount != null && (
                <Text style={{ fontSize: 24, fontWeight: "800", color: colour.text, marginTop: 8 }}>{randCents(amount)}</Text>
              )}
            </View>

            {noRate ? (
              <Text style={{ fontSize: 14, color: colour.text, marginTop: space.md, lineHeight: 20 }}>
                {`${company} hasn't set a rate for work trips yet. Ask them to add it, then you can claim this trip.`}
              </Text>
            ) : noKm ? (
              <Text style={{ fontSize: 14, color: colour.text, marginTop: space.md, lineHeight: 20 }}>
                This trip has no km to claim.
              </Text>
            ) : (
              <>
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: colour.text, marginTop: space.md, marginBottom: 6 }}>
                  Add a note (optional)
                </Text>
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  maxLength={500}
                  multiline
                  placeholder="What it was for"
                  placeholderTextColor={colour.textHint}
                  style={{
                    minHeight: 70, borderRadius: radius.md, borderWidth: 1.5, borderColor: colour.border,
                    padding: 12, fontSize: 15, color: colour.text, textAlignVertical: "top",
                  }}
                />
                {record.kind === "expense" && (
                  <Text style={{ fontSize: 12.5, color: colour.textSub, marginTop: 8, lineHeight: 18 }}>
                    Once the company pays you back, this no longer counts towards your own tax.
                  </Text>
                )}
              </>
            )}
            {!noRate && !noKm && (
              <PrimaryButton label={sending ? "Sending..." : "Send claim"} onPress={send} disabled={sending} />
            )}
            <SecondaryButton label="Cancel" onPress={close} />
          </>
        )}
      </Sheet>
    </>
  );
}
