// A tappable "From" / "To" date field that opens the native date picker
// (inline sheet on iOS, system dialog on Android). Values are "YYYY-MM-DD".
// Used by the receipt export and the VAT summary's custom dates.

import { localISODate } from "@/lib/dateInput";
import { colour, radius, space } from "@/tokens";
import DateTimePicker from "@react-native-community/datetimepicker";
import React, { useState } from "react";
import { Modal, Platform, Text, TouchableOpacity, View } from "react-native";

function fromISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fmtDisplay(s: string): string {
  return fromISODate(s).toLocaleDateString("en-ZA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function DateRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const handleChange = (event: any, selected?: Date) => {
    if (Platform.OS === "android") setOpen(false);
    if (event.type === "dismissed") return;
    if (selected) onChange(localISODate(selected));
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={{
          flex: 1,
          backgroundColor: colour.surface1,
          borderRadius: radius.sm,
          borderWidth: 1,
          borderColor: colour.borderLight,
          paddingVertical: 10,
          paddingHorizontal: 12,
        }}
      >
        <Text style={{ fontSize: 10, fontWeight: "700", color: colour.textSub, letterSpacing: 0.4 }}>
          {label.toUpperCase()}
        </Text>
        <Text style={{ fontSize: 14, fontWeight: "700", color: colour.text, marginTop: 2 }}>
          {fmtDisplay(value)}
        </Text>
      </TouchableOpacity>

      {open && Platform.OS === "android" && (
        <DateTimePicker
          value={fromISODate(value)}
          mode="date"
          display="default"
          maximumDate={new Date()}
          onChange={handleChange}
        />
      )}

      {Platform.OS === "ios" && (
        <Modal visible={open} transparent animationType="slide">
          <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" }}>
            <View style={{ backgroundColor: colour.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.md }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space.sm }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{label}</Text>
                <TouchableOpacity onPress={() => setOpen(false)}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colour.primary }}>Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={fromISODate(value)}
                mode="date"
                display="inline"
                maximumDate={new Date()}
                onChange={handleChange}
              />
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
