import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";
import { trackFunnel } from "@/services/funnelService";
import {
  useAuthStore,
  SUPABASE_CV_BACKUP_KEY,
  getMemPkceVerifier,
  clearMemPkceVerifier,
} from "@/stores/authStore";
import { colour } from "@/tokens";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";

WebBrowser.maybeCompleteAuthSession();

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split(".")[0];
const CV_KEY = `sb-${PROJECT_REF}-auth-token-code-verifier`;
const SESSION_KEY = `sb-${PROJECT_REF}-auth-token`;

// Bypass supabase.auth.exchangeCodeForSession() because it calls _acquireLock(),
// which blocks behind the session-recovery lock that Supabase acquires when the
// app returns to foreground. With no active session (user is waiting to confirm),
// that lock can be held for the full lockAcquireTimeout — causing an infinite
// "Signing in..." screen. Instead: raw fetch to the token endpoint, write the
// session to AsyncStorage directly, and update authStore without the lock.
// Google sign-in can open this screen twice for one code (the browser's
// redirect and the re-routed link), and both used to exchange it: one won and
// the other got "flow_state_not_found". Share one exchange per code instead.
const exchanges = new Map<string, Promise<{ error: string | null }>>();
function exchangeOnce(authCode: string): Promise<{ error: string | null }> {
  let p = exchanges.get(authCode);
  if (!p) {
    p = directPkceExchange(authCode);
    exchanges.set(authCode, p);
  }
  return p;
}

// One token request, given up after 15 seconds. On 10 Dec 2026 a request never
// reached the server and the screen waited 30 seconds and failed, so a stalled
// or failed request is sent once more. (A request that never arrived leaves
// the code unused, so the retry can still succeed.)
async function postToken(authCode: string, codeVerifier: string): Promise<Response> {
  let lastError: any;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const abort = setTimeout(() => controller.abort(), 15_000);
    try {
      return await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ auth_code: authCode, code_verifier: codeVerifier }),
        signal: controller.signal,
      });
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(abort);
    }
  }
  throw lastError;
}

async function directPkceExchange(authCode: string): Promise<{ error: string | null }> {
  if (useAuthStore.getState().isAuthenticated) return { error: null };

  // Source of truth priority (highest → lowest):
  //   1. In-memory module variable — set in authStore.signUp(), immune to
  //      _removeSession() and to initialise() re-populating CV_KEY with stale
  //      verifiers from earlier sessions.
  //   2. AsyncStorage backup — survives app restart mid-flow.
  //   3. CV_KEY — last resort; may hold a stale value restored by initialise().
  let codeVerifier: string | null = getMemPkceVerifier();

  if (!codeVerifier) {
    // Backup was stored by our hook/manual-capture WITHOUT JSON wrapping, so
    // a plain AsyncStorage.getItem is correct here.
    const backup = await AsyncStorage.getItem(SUPABASE_CV_BACKUP_KEY).catch(() => null);
    codeVerifier = backup ?? null;
  }

  if (!codeVerifier) {
    // CV_KEY is written by auth-js via setItemAsync which JSON.stringifies the
    // value. We must JSON.parse to get the actual verifier string.
    const rawStored = await AsyncStorage.getItem(CV_KEY).catch(() => null);
    if (rawStored) {
      try { codeVerifier = JSON.parse(rawStored); } catch { codeVerifier = rawStored; }
    }
  }

  // Strip the /recovery suffix (password-reset flow) if present
  codeVerifier = codeVerifier?.split("/")[0] ?? null;

  // Clean up backup and memory copy — one-shot
  clearMemPkceVerifier();
  await AsyncStorage.removeItem(SUPABASE_CV_BACKUP_KEY).catch(() => {});

  if (!codeVerifier) {
    return { error: "PKCE verifier missing — please sign in again." };
  }

  let response: Response;
  try {
    response = await postToken(authCode, codeVerifier);
  } catch (e: any) {
    return {
      error:
        e.name === "AbortError"
          ? "Sign-in timed out — please try again."
          : (e.message ?? "Network error during sign-in."),
    };
  }

  if (!response.ok) {
    const rawText = await response.text().catch(() => "");
    let body: any = {};
    try { body = JSON.parse(rawText); } catch {}
    return {
      error:
        body.error_description ??
        body.error ??
        `[${response.status}] ${rawText.slice(0, 200) || "(empty body)"}`,
    };
  }

  const tokens = await response.json();
  const userId: string | undefined = tokens.user?.id;
  const userEmail: string = tokens.user?.email ?? "";

  if (!userId) {
    return { error: "Invalid token response — no user ID in response." };
  }

  // Remove the used verifier
  await AsyncStorage.removeItem(CV_KEY).catch(() => {});

  // Write session to AsyncStorage so gotrue-js picks it up on the next
  // __loadSession() call without needing to go through the lock.
  const session = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_in: tokens.expires_in ?? 3600,
    expires_at:
      tokens.expires_at ??
      Math.round(Date.now() / 1000) + (tokens.expires_in ?? 3600),
    token_type: tokens.token_type ?? "bearer",
    user: tokens.user,
  };
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session)).catch(() => {});

  // Loads the profile too, so Home opens on the right role.
  await useAuthStore.getState().finishSignIn(userId, userEmail);

  return { error: null };
}

export default function AuthCallbackScreen() {
  const router = useRouter();
  const { user, isInitialised, pendingEmailVerification, resendVerification } = useAuthStore();
  const params = useLocalSearchParams<{ code?: string; error?: string; error_code?: string }>();
  const rawCode = Array.isArray(params.code) ? params.code[0] : params.code;
  const code = rawCode?.split("#")[0] || undefined;
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  // Fallback: when the deep link opens the app from the background, Expo Router
  // can navigate to auth/callback before useLocalSearchParams resolves the code
  // from the URL. useURL() is reactive and always carries the latest deep-link
  // URL, so we can parse the code (and any error params) from it directly.
  const linkingUrl = Linking.useURL();
  const { codeFromLink, errorFromLink } = useMemo(() => {
    if (!linkingUrl?.includes("auth/callback")) {
      return { codeFromLink: undefined, errorFromLink: undefined };
    }
    const codeM = linkingUrl.match(/[?&]code=([^&#]+)/);
    const errM = linkingUrl.match(/[?&](?:error_code|error)=([^&#]+)/);
    return {
      codeFromLink: codeM?.[1]?.split("#")[0],
      errorFromLink: errM?.[1]
        ? decodeURIComponent(errM[1].replace(/\+/g, " "))
        : undefined,
    };
  }, [linkingUrl]);

  // Combine: prefer route param (fastest), fall back to raw Linking URL
  const effectiveCode = code || codeFromLink;

  // Collect any error signal from URL params or the raw Linking URL
  const rawParamsError =
    (Array.isArray(params.error_code) ? params.error_code[0] : params.error_code) ||
    (Array.isArray(params.error) ? params.error[0] : params.error);
  const urlError = rawParamsError || errorFromLink;

  // Dismiss the Chrome Custom Tab as soon as the callback screen mounts.
  // Guard: on iOS the browser is already gone by the time the deep-link fires.
  // dismissBrowser() is async and rejects if no session is open, but on
  // Android the native module doesn't implement it at all — it returns
  // undefined (not a Promise), so a bare .catch() throws. Promise.resolve()
  // normalises both cases.
  useEffect(() => {
    Promise.resolve(WebBrowser.dismissBrowser()).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isInitialised) return;

    // Supabase returned an error in the redirect URL (e.g. otp_expired,
    // access_denied). errorMsg below shows it straight away, so skip the
    // exchange instead of running the polling path for 10 seconds.
    if (urlError) return;

    let active = true;

    const doExchange = async () => {
      try {
        if (!effectiveCode) {
          // No code yet — poll briefly in case a session arrives via another path
          let pollCount = 0;
          const interval = setInterval(async () => {
            pollCount++;
            if (!active) { clearInterval(interval); return; }
            const { data: { session } } = await supabase.auth.getSession();
            const emailConfirmed =
              session?.user && (!session.user.email || !!session.user.email_confirmed_at);
            if (emailConfirmed && active) {
              clearInterval(interval);
              useAuthStore.getState().finishSignIn(session!.user.id, session!.user.email ?? "");
            } else if (pollCount > 10) {
              clearInterval(interval);
              if (active)
                setExchangeError("Sign-in timed out — no code received from provider.");
            }
          }, 1000);
          return;
        }

        const { error } = await exchangeOnce(effectiveCode);

        if (!active) return;
        if (error) setExchangeError(error);
        // On success: authStore.user is set → useEffect([user]) navigates to tabs
      } catch (e: any) {
        if (active) setExchangeError(e?.message ?? "Unexpected error during sign-in.");
      }
    };

    doExchange();
    return () => { active = false; };
  }, [effectiveCode, isInitialised, urlError]);

  // A URL error wins over anything the exchange reported, as before.
  const urlErrorMsg =
    isInitialised && urlError
      ? urlError === "otp_expired" ||
        urlError === "access_denied" ||
        urlError.toLowerCase().includes("expired")
        ? "This confirmation link has expired or has already been used. Tap below to send a new one."
        : `Sign-in error: ${urlError}`
      : null;
  const errorMsg = urlErrorMsg ?? exchangeError;

  useEffect(() => {
    if (user) {
      trackFunnel("callback_ok");
      Promise.resolve(WebBrowser.dismissBrowser()).catch(() => {});
      router.replace("/(tabs)");
    }
  }, [user]);

  useEffect(() => {
    if (errorMsg) trackFunnel("callback_failed", { error: errorMsg.slice(0, 200) });
  }, [errorMsg]);

  if (errorMsg) {
    const isBadVerifier =
      errorMsg.includes("bad_code_verifier") ||
      errorMsg.includes("code challenge does not match");
    const isExpiredLink =
      errorMsg.includes("expired") || errorMsg.includes("access_denied");
    // The verifier only exists on the device/app-install that started sign-up.
    // Opening the link on a different device (e.g. confirming on a desktop
    // email client, or a second phone) hits this — but Supabase already marks
    // the account confirmed server-side the moment the link is opened, so this
    // isn't a failure: the user just needs to sign in normally with their password.
    const isCrossDeviceConfirm = errorMsg.includes("PKCE verifier missing");
    const showResend = isBadVerifier || isExpiredLink;
    const displayMsg =
      isCrossDeviceConfirm
        ? "Your email has been confirmed. Please sign in with your email and password."
        : isBadVerifier
        ? "Your confirmation link is outdated. Tap the button below to send a new one and try again."
        : isExpiredLink
        ? "This confirmation link has expired or has already been used. Tap below to send a new one."
        : errorMsg;

    const handleResendFromError = async () => {
      if (!pendingEmailVerification) {
        router.replace("/sign-up");
        return;
      }
      setResending(true);
      try {
        await resendVerification(pendingEmailVerification);
        router.replace("/email-verification");
      } finally {
        setResending(false);
      }
    };

    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colour.background,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 32,
        }}
      >
        <Text
          style={{
            color: colour.text,
            fontSize: 14,
            fontWeight: "600",
            textAlign: "center",
          }}
        >
          {displayMsg}
        </Text>
        {showResend && (
          <TouchableOpacity
            onPress={handleResendFromError}
            disabled={resending}
            style={{
              backgroundColor: colour.primary,
              paddingVertical: 12,
              paddingHorizontal: 24,
              borderRadius: 8,
              marginTop: 8,
              opacity: resending ? 0.6 : 1,
            }}
          >
            <Text style={{ color: colour.onPrimary, fontWeight: "700", fontSize: 15 }}>
              {resending ? "Sending…" : "Send new confirmation email"}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => router.replace("/sign-in")}
          style={{
            backgroundColor: showResend ? "transparent" : colour.primary,
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 8,
            borderWidth: showResend ? 1 : 0,
            borderColor: colour.primary,
          }}
        >
          <Text
            style={{
              color: showResend ? colour.primary : colour.onPrimary,
              fontWeight: "700",
              fontSize: 15,
            }}
          >
            {isCrossDeviceConfirm ? "Go to Sign In" : "Back to Sign In"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colour.background,
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 32,
      }}
    >
      <ActivityIndicator color={colour.primary} size="large" />
      <Text
        style={{
          color: colour.textSub,
          fontSize: 13,
          fontWeight: "600",
          textAlign: "center",
        }}
      >
        Signing in…
      </Text>
    </View>
  );
}
