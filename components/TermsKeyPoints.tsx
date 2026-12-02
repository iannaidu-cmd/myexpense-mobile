import { TERMS_KEY_POINTS } from "@/constants/legal";
import { colour, radius, space } from "@/tokens";
import { Text, View } from "react-native";

// The main points of the terms, in a white card. Shown at the top of the Terms
// of service and on the terms-accept screen, before the user agrees, so the
// important terms are brought to their attention in a clear and prominent way
// (Consumer Protection Act section 49).
export function TermsKeyPoints() {
  return (
    <View
      style={{
        backgroundColor: colour.white,
        borderWidth: 1,
        borderColor: colour.border,
        borderRadius: radius.lg,
        padding: space.lg,
        marginBottom: space.xl,
        shadowColor: colour.text,
        shadowOpacity: 0.05,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text, marginBottom: space.sm }}>
        The main points
      </Text>
      {TERMS_KEY_POINTS.map((point) => (
        <View key={point} style={{ flexDirection: "row", gap: space.sm, marginBottom: space.xs }}>
          <Text style={{ fontSize: 14, color: colour.textSub, lineHeight: 22 }}>•</Text>
          <Text style={{ flex: 1, fontSize: 14, color: colour.textSub, lineHeight: 22 }}>{point}</Text>
        </View>
      ))}
    </View>
  );
}
