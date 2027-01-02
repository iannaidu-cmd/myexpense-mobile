// ─── New trip sheet (Phase 2 design) ─────────────────────────────────────────
// What the mileage tracker asks before a trip starts: the vehicle, the type
// of trip and why they're going. Shown in phase2_roles builds; live builds
// keep the list in app/mileage-tracker.tsx.
import { VehiclePicker } from "@/components/VehiclePicker";
import { BrandIcon } from "@/components/ui/BrandIcon";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { WORK_TRIP_PURPOSES } from "@/constants/tripPurposes";
import { vehicleLabel, type Vehicle } from "@/stores/vehicleStore";
import { colour, radius, space } from "@/tokens";
import React, { useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";
import { SvgXml } from "react-native-svg";

// Start to a work stop, drawn with the brand colours.
const TRIP_ART = `<svg viewBox="0 0 320 72" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="72" rx="16" fill="${colour.primaryLight}"/><circle cx="268" cy="-8" r="62" fill="#DCDAF8"/><circle cx="30" cy="84" r="36" fill="#E3F5F3"/><path d="M52 46c34 0 40-26 78-26s46 30 86 30 34-22 56-26" fill="none" stroke="${colour.primary}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 9"/><circle cx="52" cy="46" r="10" fill="${colour.primary}"/><circle cx="52" cy="46" r="4" fill="#fff"/><path d="M272 6c-8.3 0-15 6.5-15 14.6 0 11 15 25 15 25s15-14 15-25C287 12.5 280.3 6 272 6z" fill="${colour.brandTeal}" stroke="${colour.noir}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="272" cy="20.5" r="5.2" fill="#fff" stroke="${colour.noir}" stroke-width="2.2"/><text x="52" y="67" text-anchor="middle" font-size="10.5" font-weight="700" fill="${colour.primary}">Start</text><text x="272" y="62" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1F8F86">Work stop</text></svg>`;

const TILE_COLOURS = [
  { bg: colour.primary, icon: colour.white },
  { bg: colour.brandTeal, icon: colour.noir },
  { bg: colour.gold, icon: colour.noir },
  { bg: colour.primary, icon: colour.white },
  { bg: colour.brandTeal, icon: colour.noir },
];

const eyebrow = {
  fontSize: 12, fontWeight: "700" as const, letterSpacing: 1, textTransform: "uppercase" as const,
  color: colour.textSub, marginTop: 14, marginBottom: 6, marginHorizontal: 2,
};

export function NewTripSheet({
  vehicles,
  selectedVehicleId,
  onSelectVehicle,
  onAddVehicle,
  purposeKey,
  onPurpose,
  note,
  onNote,
  claimLine,
  startBlocked,
  blockedReason,
  onStart,
  onCancel,
}: {
  vehicles: Vehicle[];
  selectedVehicleId: string | null;
  onSelectVehicle: (id: string) => void;
  onAddVehicle: () => void;
  purposeKey: string;
  onPurpose: (p: (typeof WORK_TRIP_PURPOSES)[number]) => void;
  note: string;
  onNote: (t: string) => void;
  /** What these trips count towards, for this person. Null hides the line. */
  claimLine: string | null;
  startBlocked: boolean;
  blockedReason: string;
  onStart: () => void;
  onCancel: () => void;
}) {
  const [choosingVehicle, setChoosingVehicle] = useState(false);
  const vehicle = vehicles.find((v) => v.id === selectedVehicleId) ?? null;

  return (
    <View>
      <View style={{ width: 40, height: 5, borderRadius: radius.pill, backgroundColor: colour.border, alignSelf: "center", marginBottom: 10 }} />
      <View accessible={false} importantForAccessibility="no-hide-descendants">
        <SvgXml xml={TRIP_ART} width="100%" height={64} />
      </View>
      <Text style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.6, color: colour.text, marginTop: 10 }}>New trip</Text>
      <Text style={{ fontSize: 13.5, color: colour.textMid, marginTop: 2, lineHeight: 19 }}>
        SARS needs to know which vehicle you used and why you went.
      </Text>

      {/* Vehicle */}
      <Text style={eyebrow}>Vehicle</Text>
      {vehicle && !choosingVehicle ? (
        <View style={{
          flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colour.white,
          borderWidth: 1, borderColor: colour.borderLight, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 12,
        }}>
          <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colour.primary, alignItems: "center", justifyContent: "center" }}>
            <BrandIcon name="car" size={18} color={colour.white} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }} numberOfLines={1}>{vehicleLabel(vehicle)}</Text>
            {!!vehicle.registration && <Text style={{ fontSize: 12.5, color: colour.textSub }}>{vehicle.registration}</Text>}
          </View>
          <TouchableOpacity onPress={() => setChoosingVehicle(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Change vehicle">
            <Text style={{ fontSize: 14, fontWeight: "700", color: colour.primary }}>Change</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <VehiclePicker
          vehicles={vehicles}
          selectedId={selectedVehicleId}
          onSelect={(id) => { onSelectVehicle(id); setChoosingVehicle(false); }}
          onAddVehicle={onAddVehicle}
        />
      )}

      {/* Type of trip */}
      <Text style={eyebrow}>Type of trip</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
        {WORK_TRIP_PURPOSES.map((p, i) => {
          const on = p.key === purposeKey;
          const last = i === WORK_TRIP_PURPOSES.length - 1 && WORK_TRIP_PURPOSES.length % 2 === 1;
          const tile = TILE_COLOURS[i % TILE_COLOURS.length];
          return (
            <TouchableOpacity
              key={p.key}
              onPress={() => onPurpose(p)}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${p.label}. ${p.sub}`}
              style={{
                width: last ? "100%" : "48.5%", minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10,
                paddingVertical: 8, paddingLeft: 10, paddingRight: on ? 28 : 10, borderRadius: 16,
                backgroundColor: on ? colour.primaryLight : colour.white,
                borderWidth: on ? 2 : 1, borderColor: on ? colour.primary : colour.borderLight,
              }}
            >
              <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: tile.bg, alignItems: "center", justifyContent: "center" }}>
                <BrandIcon name={p.icon} size={17} color={tile.icon} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text }} numberOfLines={1}>{p.label}</Text>
                <Text style={{ fontSize: 11.5, color: colour.textSub, marginTop: 1 }} numberOfLines={1}>{p.sub}</Text>
              </View>
              {on && (
                <View style={{
                  position: "absolute", top: 8, right: 8, width: 18, height: 18, borderRadius: 9,
                  backgroundColor: colour.primary, alignItems: "center", justifyContent: "center",
                }}>
                  <BrandIcon name="tick" size={12} color={colour.white} strokeWidth={3} />
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Reason */}
      <Text style={eyebrow}>Why are you going? SARS needs this</Text>
      <TextInput
        value={note}
        onChangeText={onNote}
        placeholder="e.g. Meeting with ABC Ltd about an order"
        placeholderTextColor={colour.textHint}
        style={{
          backgroundColor: colour.white, borderWidth: 1, borderColor: colour.borderLight, borderRadius: 14,
          paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: colour.text,
        }}
      />
      {claimLine && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
          <BrandIcon name="tick" size={15} color="#1F8F86" strokeWidth={2.4} />
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#1F8F86", flex: 1 }}>{claimLine}</Text>
        </View>
      )}

      <TouchableOpacity
        onPress={onStart}
        disabled={startBlocked}
        activeOpacity={0.85}
        style={{
          height: 52, borderRadius: radius.pill, backgroundColor: colour.primary, marginTop: 12,
          flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: startBlocked ? 0.45 : 1,
        }}
      >
        <IconSymbol name="play.fill" size={14} color={colour.onPrimary} />
        <Text style={{ fontSize: 15, fontWeight: "600", color: colour.onPrimary }}>Start tracking</Text>
      </TouchableOpacity>
      {startBlocked && (
        <Text style={{ fontSize: 12.5, color: colour.textSub, textAlign: "center", marginTop: 6 }}>{blockedReason}</Text>
      )}
      <TouchableOpacity onPress={onCancel} style={{ alignItems: "center", paddingVertical: space.sm, marginTop: 4 }}>
        <Text style={{ fontSize: 13, color: colour.textSub }}>Cancel</Text>
      </TouchableOpacity>
    </View>
  );
}
