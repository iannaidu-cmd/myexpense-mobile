import { supabase } from "@/lib/supabase";
import { trackFunnel } from "@/services/funnelService";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
    AppState,
    AppStateStatus,
    ScrollView,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface VerifyEmailScreenProps {
  email?: string;
}

export function VerifyEmailScreen({
  email = "your@email.com",
}: VerifyEmailScreenProps) {
  const router = useRouter();
  const { initialise, clearPendingEmailVerification, resendVerification } = useAuthStore();
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const appState = useRef(AppState.currentState);

  const checkConfirmed = async () => {
    const { data } = await supabase.auth.getSession();
    const emailConfirmed =
      data.session?.user &&
      (!data.session.user.email || !!data.session.user.email_confirmed_at);
    if (emailConfirmed) {
      await initialise();
      router.replace("/(tabs)");
    }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        if (
          appState.current?.match(/inactive|background/) &&
          nextState === "active"
        ) {
          await checkConfirmed();
        }
        appState.current = nextState;
      }
    );
    // Safety net: the confirmation link opens externally (Mail → Safari), and
    // the background→active AppState transition this relies on is not always
    // reliable (e.g. iPadOS Stage Manager keeps the app "active" the whole
    // time). Poll independently so we don't depend solely on that transition.
    const poll = setInterval(checkConfirmed, 4000);
    return () => {
      subscription.remove();
      clearInterval(poll);
    };
  }, []);

  const handleResend = async () => {
    setResendLoading(true);
    trackFunnel("verification_resend");
    try {
      await resendVerification(email ?? "");
      setResendSent(true);
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colour.background }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: space.lg,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top flex spacer */}
        <View style={{ flex: 1, minHeight: 48 }} />

        {/* Icon */}
        <View style={{ alignItems: "center", marginBottom: space.xxl }}>
          <View style={{ position: "relative" }}>
            <View
              style={{
                width: 88,
                height: 88,
                borderRadius: 24,
                backgroundColor: colour.primary,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <IconSymbol name="envelope.fill" size={40} color={colour.onPrimary} />
            </View>
            <View
              style={{
                position: "absolute",
                bottom: -6,
                right: -6,
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: colour.primary300,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 3,
                borderColor: colour.background,
              }}
            >
              <IconSymbol name="checkmark" size={13} color={colour.onPrimary} />
            </View>
          </View>
        </View>

        {/* Title */}
        <Text
          style={{
            ...typography.h1,
            fontWeight: "800",
            color: colour.text,
            textAlign: "center",
            marginBottom: space.sm,
          }}
        >
          Check your email
        </Text>

        {/* Subtitle */}
        <Text
          style={{
            ...typography.bodyM,
            color: colour.textSub,
            textAlign: "center",
            marginBottom: space.lg,
          }}
        >
          We sent a confirmation link to
        </Text>

        {/* Email pill */}
        <View
          style={{
            backgroundColor: colour.white,
            borderRadius: radius.pill,
            paddingVertical: space.md,
            paddingHorizontal: space.lg,
            flexDirection: "row",
            alignItems: "center",
            gap: space.sm,
            alignSelf: "center",
            marginBottom: space.xl,
          }}
        >
          <IconSymbol name="envelope.fill" size={15} color={colour.primary} />
          <Text
            style={{
              ...typography.bodyM,
              fontWeight: "600",
              color: colour.text,
            }}
            numberOfLines={1}
          >
            {email}
          </Text>
        </View>

        {/* Instruction */}
        <Text
          style={{
            ...typography.bodyM,
            color: colour.text,
            textAlign: "center",
            marginBottom: space.xl,
          }}
        >
          Open it and tap{" "}
          <Text style={{ fontWeight: "700" }}>"Confirm my email"</Text>. We'll{"\n"}
          sign you in here automatically.
        </Text>

        {/* Waiting indicator */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: space.sm,
          }}
        >
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: colour.primary200,
            }}
          />
          <Text
            style={{
              ...typography.bodyS,
              color: colour.textSub,
              fontWeight: "600",
            }}
          >
            Waiting for you to confirm
          </Text>
        </View>

        {/* Bottom flex spacer */}
        <View style={{ flex: 2, minHeight: 48 }} />

        {/* Resend button */}
        {resendSent ? (
          <View
            style={{
              backgroundColor: colour.white,
              borderWidth: 1,
              borderColor: colour.border,
              borderRadius: radius.md,
              padding: space.md,
              marginBottom: space.md,
              alignItems: "center",
            }}
          >
            <Text style={{ ...typography.bodyS, color: colour.primary, fontWeight: "600" }}>
              Confirmation email resent — check your inbox.
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            onPress={handleResend}
            disabled={resendLoading}
            style={{
              backgroundColor: colour.primary,
              borderRadius: radius.pill,
              height: 56,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: space.md,
              opacity: resendLoading ? 0.6 : 1,
            }}
          >
            <Text style={{ ...typography.btnL, color: colour.onPrimary }}>
              {resendLoading ? "Sending…" : "Resend confirmation email"}
            </Text>
          </TouchableOpacity>
        )}

        {/* Already confirmed elsewhere (e.g. link opened in a browser, not the
            app) — the account is confirmed server-side the moment the link is
            tapped, even if this device never receives a local session. Give
            the user a way out instead of leaving them stuck on this screen. */}
        <TouchableOpacity
          onPress={() => { clearPendingEmailVerification(); router.replace("/sign-in"); }}
          style={{
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
          }}
        >
          <Text style={{ ...typography.btnL, color: colour.primary, fontWeight: "700" }}>
            Already confirmed? Sign in
          </Text>
        </TouchableOpacity>

        {/* Use a different email */}
        <TouchableOpacity
          onPress={() => { clearPendingEmailVerification(); router.replace("/sign-up"); }}
          style={{
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
          }}
        >
          <Text style={{ ...typography.btnL, color: colour.primary }}>
            Use a different email
          </Text>
        </TouchableOpacity>

        <View style={{ marginBottom: space.xxl }} />
      </ScrollView>
    </SafeAreaView>
  );
}
