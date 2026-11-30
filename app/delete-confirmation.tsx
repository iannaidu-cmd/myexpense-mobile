import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { colour, radius, space, typography } from "@/tokens";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
    ActivityIndicator,
    StatusBar,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

export default function DeleteConfirmationScreen() {
  const router = useRouter();
  // Phase 2 scaffold: the expense comes from route params, never a hard-coded record.
  const params = useLocalSearchParams<{ description?: string; amount?: string; category?: string; date?: string }>();
  const expense = {
    description: params.description ?? "",
    amount: params.amount ?? "0",
    category: params.category ?? "",
    date: params.date ?? "",
  };
  const [loading, setLoading] = useState(false);
  const [deleted, setDeleted] = useState(false);

  const handleDelete = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setLoading(true);
    await new Promise((r) => setTimeout(r, 800));
    setLoading(false);
    setDeleted(true);
    setTimeout(() => router.replace("/expense-history" as any), 1200);
  };

  if (deleted) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: colour.bgPage,
          alignItems: "center",
          justifyContent: "center",
          padding: space.lg,
        }}
      >
        <View
          style={{
            width: 72,
            height: 72,
            borderRadius: 36,
            backgroundColor: "transparent",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.xl,
          }}
        >
          <IconSymbol name="checkmark" size={32} color={colour.text} />
        </View>
        <Text
          style={[
            typography.heading3,
            {
              color: colour.textPrimary,
              textAlign: "center",
              marginBottom: space.sm,
            },
          ]}
        >
          Expense Deleted
        </Text>
        <Text
          style={[
            typography.bodyM,
            { color: colour.textSecondary, textAlign: "center" },
          ]}
        >
          The expense has been removed from your records.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={["top"]}
      style={{ flex: 1, backgroundColor: colour.bgPage }}
    >
      <StatusBar barStyle="dark-content" />

      <MXHeader title="Delete expense" showBack />

      <View
        style={{ flex: 1, padding: space.lg, justifyContent: "space-between" }}
      >
        <View>
          {/* Warning icon */}
          <View
            style={{
              alignItems: "center",
              marginTop: space["3xl"],
              marginBottom: space["2xl"],
            }}
          >
            <View
              style={{
                width: 80,
                height: 80,
                borderRadius: 40,
                backgroundColor: "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <IconSymbol name="trash.fill" size={36} color={colour.danger} />
            </View>
          </View>

          <Text
            style={[
              typography.heading3,
              {
                color: colour.textPrimary,
                textAlign: "center",
                marginBottom: space.sm,
              },
            ]}
          >
            Delete this expense?
          </Text>
          <Text
            style={[
              typography.bodyM,
              {
                color: colour.textSecondary,
                textAlign: "center",
                marginBottom: space["2xl"],
              },
            ]}
          >
            This action cannot be undone. The expense will be permanently
            removed from your records and tax calculations.
          </Text>

          {/* Expense summary card */}
          <View
            style={{
              backgroundColor: colour.white,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colour.border,
              padding: space.lg,
            }}
          >
            <Text
              style={[
                typography.labelM,
                { color: colour.danger, marginBottom: space.md },
              ]}
            >
              Expense to be deleted
            </Text>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                marginBottom: space.sm,
              }}
            >
              <Text style={[typography.bodyS, { color: colour.textSecondary }]}>
                Description
              </Text>
              <Text
                style={[
                  typography.bodyM,
                  { color: colour.textPrimary, fontWeight: "500" },
                ]}
                numberOfLines={1}
              >
                {expense.description}
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                marginBottom: space.sm,
              }}
            >
              <Text style={[typography.bodyS, { color: colour.textSecondary }]}>
                Amount
              </Text>
              <Text style={[typography.amountS, { color: colour.danger }]}>
                R{" "}
                {Number(expense.amount).toLocaleString("en-ZA", {
                  minimumFractionDigits: 2,
                })}
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                marginBottom: space.sm,
              }}
            >
              <Text style={[typography.bodyS, { color: colour.textSecondary }]}>
                Category
              </Text>
              <Text style={[typography.bodyM, { color: colour.textPrimary }]}>
                {expense.category}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={[typography.bodyS, { color: colour.textSecondary }]}>
                Date
              </Text>
              <Text style={[typography.bodyM, { color: colour.textPrimary }]}>
                {expense.date}
              </Text>
            </View>
          </View>

          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.sm,
              padding: space.md,
              marginTop: space.lg,
            }}
          >
            <Text style={[typography.bodyS, { color: colour.text }]}>
              ⚠️ Deleting this expense will affect your ITR12 deduction
              calculations for the current tax year.
            </Text>
          </View>
        </View>

        {/* Actions */}
        <View style={{ gap: space.md }}>
          <TouchableOpacity
            onPress={handleDelete}
            disabled={loading}
            style={{
              backgroundColor: loading ? colour.border : colour.danger,
              borderRadius: radius.pill,
              height: 52,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {loading ? (
              <ActivityIndicator color={colour.textOnPrimary} />
            ) : (
              <Text style={[typography.btnL, { color: colour.textOnPrimary }]}>
                Yes, delete expense
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => safeBack(router)}
            style={{
              borderRadius: radius.pill,
              borderWidth: 1.5,
              borderColor: colour.border,
              height: 52,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={[typography.btnL, { color: colour.textSecondary }]}>
              Cancel — Keep Expense
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      <MXTabBar />
    </SafeAreaView>
  );
}
