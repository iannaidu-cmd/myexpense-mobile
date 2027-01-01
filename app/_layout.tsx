import { ErrorBoundary } from "@/components/ErrorBoundary";
import { NoticeHost } from "@/components/NoticeHost";
import { AuthGate } from "@/components/AuthGate";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { isEnabled } from "@/lib/featureFlags";
import { FacebookOAuthModal } from "@/components/auth/FacebookOAuthModal";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { configurePurchases } from "@/lib/purchases";
import { promptPlayUpdateIfAvailable } from "@/lib/playInAppUpdate";
import { isFirstOpen, setFunnelUser, trackFunnel } from "@/services/funnelService";
import { analyticsStatus, logScreen } from "@/lib/analytics";
import * as Sentry from "@sentry/react-native";
import {
    registerForPushNotifications,
    resetDuplicateNotificationsOnce,
    savePushToken,
    setupNotificationResponseHandler,
    syncScheduledReminders,
} from "@/services/notificationService";
import { isWorkTypeId, PENDING_WORK_TYPE_KEY } from "@/lib/workType";
import { isEarningType, PENDING_EARNING_TYPE_KEY } from "@/lib/roles";
import { profileService } from "@/services/profileService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useSubscriptionStore } from "@/stores/subscriptionStore";
import { useVehicleStore } from "@/stores/vehicleStore";
import { colour } from "@/tokens";
import {
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    useFonts,
} from "@expo-google-fonts/inter";
import {
    DarkTheme,
    DefaultTheme,
    ThemeProvider,
} from "expo-router/react-navigation";
import {
    Stack,
    useRootNavigationState,
    useRouter,
    useSegments,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as Updates from "expo-updates";
import { useEffect, useRef, useState } from "react";
import { Animated, Image, Linking, LogBox, View } from "react-native";
import "react-native-reanimated";
import "react-native-url-polyfill/auto";
import { supabase } from "@/lib/supabase";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Supabase internally console.errors when a stored refresh token is stale.
// We handle this gracefully in authStore (signOut + redirect), so suppress
// the LogBox overlay here to avoid alarming users with a red error screen.
LogBox.ignoreLogs([
  "AuthApiError: Invalid Refresh Token",
  "Unable to activate keep awake",
]);

// Records screen changes as breadcrumbs so native crashes with no JS frames
// (e.g. REACT-NATIVE-G, getChildDrawingOrder) show which screen was open.
// Sentry 8's Expo Router integration registers the navigation container itself.
const navigationIntegration = Sentry.expoRouterIntegration();

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  // JS errors captured in Expo Go; native crashes captured in dev/prod builds
  enabled: !!process.env.EXPO_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.2,
  integrations: [navigationIntegration],
  // On by default; set explicitly so a frozen UI shows up as an App Hang
  // rather than only as a WatchdogTermination (REACT-NATIVE-F).
  enableAppHangTracking: true,
});

SplashScreen.preventAutoHideAsync();

// Polls until the root navigator has committed its first state. Deep-link
// handlers run on mount/async event and can't rely on an effect dependency
// array to re-fire once ready, unlike AuthGate, so they poll a ref instead.
function waitForNavigationReady(readyRef: { current: boolean }) {
  return new Promise<void>((resolve) => {
    if (readyRef.current) {
      resolve();
      return;
    }
    const interval = setInterval(() => {
      if (readyRef.current) {
        clearInterval(interval);
        resolve();
      }
    }, 50);
  });
}


// ── Profile setup prompt ──────────────────────────────────────────────────────
// On landing on the tabs after sign-in (keyed off the tabs rather than the
// sign-in screens, because sign-in, sign-up, the OAuth callback and email
// verification each router.replace("/(tabs)") themselves):
// 1. Saves the work type picked on onboarding if the profile has none, so
//    every new account has one without seeing Profile setup.
// 2. Opens Profile setup only if the profile has no name at all (email
//    sign-up doesn't ask for one; Google/Apple/Facebook usually supply it).
//    Once per account per device, so anyone who taps "Skip" isn't sent back
//    on every launch; they can finish it on My profile instead.
function ProfileSetupPrompt() {
  const router = useRouter();
  const segments = useSegments();
  const { user, termsKnown, termsAccepted } = useAuthStore();
  const checkedFor = useRef<string | null>(null);
  const inTabs = segments[0] === "(tabs)";
  // AuthGate sends them to terms-accept first; run on the next tabs landing,
  // or Profile setup and the terms screen replace each other.
  const waitingForTerms = !termsKnown || !termsAccepted;

  useEffect(() => {
    if (!user || !inTabs || waitingForTerms) return;
    if (checkedFor.current === user.id) return;
    checkedFor.current = user.id;
    const key = `profileSetupPrompted:${user.id}`;
    (async () => {
      const profile = await profileService.getProfile(user.id);
      // Phase 2: the welcome screen choice (A0). Saved once, for an account
      // that hasn't picked yet; kept on the device to retry if the save fails.
      const pendingEarning = await AsyncStorage.getItem(PENDING_EARNING_TYPE_KEY).catch(() => null);
      if (isEarningType(pendingEarning)) {
        if (!profile?.earning_type) {
          try {
            await useAuthStore.getState().setEarningType(pendingEarning);
            await AsyncStorage.removeItem(PENDING_EARNING_TYPE_KEY).catch(() => {});
            useVehicleStore.getState().syncWearAndTear(user.id, useExpenseStore.getState().activeTaxYear);
          } catch {
            checkedFor.current = null;
          }
        } else {
          await AsyncStorage.removeItem(PENDING_EARNING_TYPE_KEY).catch(() => {});
        }
      }
      // Kept on the device if the save fails, so Profile setup (or the next
      // launch) can still use it.
      const pending = await AsyncStorage.getItem(PENDING_WORK_TYPE_KEY).catch(() => null);
      if (!profile?.work_type && isWorkTypeId(pending)) {
        try {
          await profileService.updateProfile(user.id, { work_type: pending });
          await AsyncStorage.removeItem(PENDING_WORK_TYPE_KEY).catch(() => {});
          useAuthStore.setState({ needsProfileSetup: false });
          // Work type decides whether vehicle wear & tear can be claimed.
          useVehicleStore.getState().syncWearAndTear(user.id, useExpenseStore.getState().activeTaxYear);
        } catch {
          // Retry the next time the tabs open.
          checkedFor.current = null;
        }
      }
      if (!profile?.full_name?.trim() && !(await AsyncStorage.getItem(key))) {
        AsyncStorage.setItem(key, new Date().toISOString()).catch(() => {});
        router.replace("/profile-setup");
      }
    })().catch(() => {
      // Profile didn't load (offline): try again on the next tabs landing.
      checkedFor.current = null;
    });
  }, [user?.id, inTabs, waitingForTerms]);

  return null;
}

// ── OAuth deep-link handler ───────────────────────────────────────────────────
// Two cases:
//   1. PKCE code via HTTPS App Link — when openAuthSessionAsync returns "cancel"
//      because the OS routed the intent separately, the Linking event fires with
//      the HTTPS callback URL. Extract the code and push to auth/callback.
//   2. Implicit-flow hash tokens — password-reset magic links.
function OAuthHandler() {
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const readyRef = useRef(false);
  const navReady = !!navigationState?.key;
  // Declared before the handler effect so it runs first on every commit.
  useEffect(() => {
    readyRef.current = navReady;
  }, [navReady]);

  useEffect(() => {
    const handle = async (url: string | null | undefined) => {
      if (!url) return;

      // Custom scheme (email confirmation, Google/email OAuth) or the
      // verified HTTPS App Link (Facebook OAuth — see facebookAuthService.ts
      // for why Facebook needs this instead of the custom scheme). Pass the
      // full query string through verbatim rather than only extracting
      // `code` — previously any redirect carrying `error`/`error_code`
      // instead of a code was silently dropped here with no sign to the
      // user of what went wrong. auth/callback.tsx already knows how to
      // surface those params; this just stops swallowing them beforehand.
      if (url.startsWith("myexpense://auth/callback") || url.includes("myexpense.co.za/auth/callback")) {
        const hasCode = /[?&]code=/.test(url);
        const hasError = /[?&](?:error|error_code)=/.test(url);
        if (hasCode || hasError) {
          await waitForNavigationReady(readyRef);
          const queryIdx = url.indexOf("?");
          const query = queryIdx >= 0 ? url.slice(queryIdx) : "";
          router.replace(`/auth/callback${query}` as any);
          return;
        }
      }

      // Implicit-flow hash tokens (password-reset magic links)
      const hashIdx = url.indexOf("#");
      const hash = hashIdx >= 0 ? url.slice(hashIdx + 1) : "";
      if (!hash) return;
      const p = new URLSearchParams(hash);
      const at = p.get("access_token");
      const rt = p.get("refresh_token");
      if (at && rt) {
        try {
          // Guard against overwriting an already-authenticated session (e.g. a
          // duplicate deep-link event). But DO allow overwriting an unconfirmed
          // temporary session — that's exactly the email-confirmation case.
          if (useAuthStore.getState().isAuthenticated) return;
          await supabase.auth.setSession({ access_token: at, refresh_token: rt });
        } catch {
          // Silent
        }
      }
    };
    Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener("url", ({ url }) => handle(url));
    return () => sub.remove();
  }, []);
  return null;
}

// ── OTA update check ──────────────────────────────────────────────────────────
// Silently checks for and downloads a JS-only OTA update (published via
// `eas update`) on cold start. Never applies mid-session — a fetched update
// only takes effect the next time the app is cold-started, matching
// expo-updates' own default semantics (app.config.js sets checkAutomatically
// explicitly to the same behavior). isEnabled is false in Expo Go and dev
// builds, where the updates module isn't active.
function OTAUpdateCheck() {
  useEffect(() => {
    if (!Updates.isEnabled) return;
    (async () => {
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) await Updates.fetchUpdateAsync();
      } catch (e) {
        // Offline or update server unreachable: expected, don't report
        // (was Sentry REACT-NATIVE-B / REACT-NATIVE-K noise).
        if (__DEV__) console.warn(e);
      }
    })();
  }, []);
  return null;
}

// ── Google Play store update prompt (Android) ────────────────────────────────
// Once per cold start, after the session has loaded so the splash is gone.
// See lib/playInAppUpdate.ts.
function PlayStoreUpdateCheck() {
  const { isInitialised } = useAuthStore();
  const checked = useRef(false);
  useEffect(() => {
    if (!isInitialised || checked.current) return;
    checked.current = true;
    promptPlayUpdateIfAvailable();
  }, [isInitialised]);
  return null;
}

// ── RevenueCat setup ─────────────────────────────────────────────────────────
function PurchasesSetup() {
  const { user, isInitialised } = useAuthStore();
  const { refresh } = useSubscriptionStore();

  useEffect(() => {
    // Wait for the saved session to load so RevenueCat is configured with the
    // Supabase user ID up front, instead of creating an anonymous ID first.
    // isInitialised is set on every path in authStore.initialise (incl. errors).
    if (!isInitialised) return;
    configurePurchases(user?.id);
    // Refresh subscription state whenever auth changes
    refresh("launch").catch(console.warn);
  }, [isInitialised, user?.id]);

  return null;
}

// ── Sign-up funnel tracking ──────────────────────────────────────────────────
// Logs app opens and the first-run / auth screens a device reaches, so we can
// see where new users stop before creating an account (see funnelService).
const FUNNEL_SCREENS = new Set([
  "onboarding-step-1", "sign-up", "sign-in", "email-verification", "auth",
  "forgot-password", "profile-setup", "terms-accept", "(tabs)",
]);

function FunnelTracker() {
  const { user, isInitialised } = useAuthStore();
  const segments = useSegments();
  const screen = segments[0] as string | undefined;
  const opened = useRef(false);

  useEffect(() => {
    if (!isInitialised) return;
    setFunnelUser(user?.id ?? null);
    if (!opened.current) {
      opened.current = true;
      trackFunnel("app_open", { first: isFirstOpen(), signed_in: !!user });
      analyticsStatus()
        .then((s) => trackFunnel("ga4_status", s))
        .catch(() => {});
    }
  }, [isInitialised, user?.id]);

  useEffect(() => {
    if (!isInitialised || !screen || !FUNNEL_SCREENS.has(screen)) return;
    trackFunnel("screen", { name: screen, signed_in: !!user });
  }, [isInitialised, screen]);

  // GA4 gets every screen, by route pattern (e.g. "(tabs)/reports"), not path,
  // so dynamic IDs never end up in screen names.
  const route = segments.join("/") || "index";
  useEffect(() => {
    if (!isInitialised) return;
    logScreen(route);
  }, [isInitialised, route]);

  return null;
}

// ── Push notification setup ───────────────────────────────────────────────────
function NotificationSetup() {
  const router = useRouter();
  const { user } = useAuthStore();

  useEffect(() => {
    if (!user) return;

    let responseSub: ReturnType<
      typeof setupNotificationResponseHandler
    > | null = null;

    const setup = async () => {
      try {
        const token = await registerForPushNotifications();
        if (token) await savePushToken(user.id, token);
      } catch (e) {
        console.warn(
          "Push token registration skipped (works in production build):",
          e,
        );
      }

      try {
        await resetDuplicateNotificationsOnce();
        // Only the reminders switched on in Me > Notifications.
        await syncScheduledReminders();
      } catch (e) {
        console.warn("Local notification scheduling failed:", e);
      }

      try {
        responseSub = setupNotificationResponseHandler((route) => {
          router.navigate(route as any);
        });
      } catch (e) {
        console.warn("Notification tap handler setup failed:", e);
      }
    };

    setup();
    return () => {
      responseSub?.remove();
    };
  }, [user?.id]);

  return null;
}

const SPLASH_MIN_MS = 4000;
const SPLASH_MAX_MS = 15000;
// Phase 2 builds show the animated opening screen (AS); it runs its own
// timing and fades out once the session check below has finished.
const ANIMATED_SPLASH = isEnabled("phase2_roles");

// Overlay opacity is controlled by RootLayout so it can fade out smoothly.
// InlineSplash only handles the logo entrance animation.
function InlineSplash({ opacity }: { opacity: Animated.Value }) {
  const [scaleAnim] = useState(() => new Animated.Value(0.85));
  useEffect(() => {
    Animated.spring(scaleAnim, { toValue: 1, delay: 200, useNativeDriver: true, tension: 60, friction: 8 }).start();
  }, []);
  return (
    <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colour.background, alignItems: "center", justifyContent: "center", opacity }}>
      <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
        <Image source={require("@/assets/images/sm_logo.gif")} style={{ width: 211, height: 211, resizeMode: "contain" }} />
      </Animated.View>
    </Animated.View>
  );
}

function RootLayout() {
  const colorScheme = useColorScheme();
  const { initialise } = useAuthStore();
  const [splashDone, setSplashDone] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [splashOpacity] = useState(() => new Animated.Value(1));
  useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    const startMs = Date.now();
    SplashScreen.hideAsync();
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, SPLASH_MAX_MS));
    Promise.race([initialise(), timeout]).then(() => {
      if (ANIMATED_SPLASH) {
        setSessionReady(true);
        return;
      }
      const elapsed = Date.now() - startMs;
      const remaining = Math.max(0, SPLASH_MIN_MS - elapsed);
      setTimeout(() => {
        Animated.timing(splashOpacity, { toValue: 0, duration: 500, useNativeDriver: true })
          .start(() => setSplashDone(true));
      }, remaining);
    });
  }, []);

  return (
    <ErrorBoundary>
    <View style={{ flex: 1 }}>
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <AuthGate />
      <ProfileSetupPrompt />
      <OAuthHandler />
      <OTAUpdateCheck />
      <PlayStoreUpdateCheck />
      <PurchasesSetup />
      <FunnelTracker />
      <NotificationSetup />
      <FacebookOAuthModal />
      {/* Every screen draws its own header (MXHeader). The default here stops a
          screen that isn't listed below from showing its route name as a
          header (company-setup, company-plans, company-details, sbc-check did). */}
      <Stack screenOptions={{ headerShown: false }}>
        {/* ── Entry ── */}
        <Stack.Screen
          name="onboarding-step-1"
          options={{ headerShown: false }}
        />
        {/* ── Auth ── */}
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ headerShown: false }} />
        <Stack.Screen name="profile-setup" options={{ headerShown: false }} />
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
        <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
        <Stack.Screen name="reset-password" options={{ headerShown: false }} />
        <Stack.Screen
          name="email-verification"
          options={{ headerShown: false }}
        />
        {/* ── Legal (accessible without login) ── */}
        <Stack.Screen name="terms" options={{ headerShown: false }} />
        <Stack.Screen name="privacy" options={{ headerShown: false }} />
        <Stack.Screen name="terms-accept" options={{ headerShown: false }} />
        {/* ── Main tabs ── */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* ── Income ── */}
        <Stack.Screen name="add-income" options={{ headerShown: false }} />
        <Stack.Screen name="add-irp5-income" options={{ headerShown: false }} />
        <Stack.Screen name="provisional-tax" options={{ headerShown: false }} />
        <Stack.Screen name="income-history" options={{ headerShown: false }} />
        <Stack.Screen name="income-detail" options={{ headerShown: false }} />
        {/* ── Expense Management ── */}
        <Stack.Screen name="add-expense-manual" options={{ headerShown: false }} />
        <Stack.Screen name="expense-detail" options={{ headerShown: false }} />
        <Stack.Screen name="expense-history" options={{ headerShown: false }} />
        <Stack.Screen name="edit-expense" options={{ headerShown: false }} />
        <Stack.Screen name="receipt-review" options={{ headerShown: false }} />
        <Stack.Screen name="scan-receipt-camera" options={{ headerShown: false }} />
        <Stack.Screen name="scan-receipt-processing" options={{ headerShown: false }} />
        <Stack.Screen name="recent-activity-feed" options={{ headerShown: false }} />
        <Stack.Screen
          name="upload-from-gallery"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="filter-sort" options={{ headerShown: false }} />
        <Stack.Screen
          name="delete-confirmation"
          options={{ headerShown: false }}
        />
        {/* ── Tax & ITR12 ── */}
        <Stack.Screen name="tax-summary" options={{ headerShown: false }} />
        <Stack.Screen name="tax-liability-inputs" options={{ headerShown: false }} />
        <Stack.Screen name="tax-liability-summary" options={{ headerShown: false }} />
        <Stack.Screen name="government-concessions" options={{ headerShown: false }} />
        <Stack.Screen
          name="itr12-export-setup"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="itr12-export-preview"
          options={{ headerShown: false }}
        />
        {/* Has its own MXHeader. Undeclared, it also got the default stack header. */}
        <Stack.Screen name="export-receipts" options={{ headerShown: false }} />
        <Stack.Screen name="export-expenses" options={{ headerShown: false }} />
        <Stack.Screen
          name="itr12-efiling-guide"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="category-breakdown"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="deductibility-guide"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="vat-summary" options={{ headerShown: false }} />
        <Stack.Screen
          name="tax-year-selector"
          options={{ headerShown: false }}
        />
        {/* ── Reports ── */}
        <Stack.Screen name="mileage-tracker" options={{ headerShown: false }} />
        <Stack.Screen name="mileage-history" options={{ headerShown: false }} />
        <Stack.Screen
          name="mileage-trip-summary"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="mileage-trip-edit" options={{ headerShown: false }} />
        <Stack.Screen name="vehicles" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-form" options={{ headerShown: false }} />
        {/* ── Settings ── */}
        <Stack.Screen name="home-office-setup" options={{ headerShown: false }} />
        <Stack.Screen name="bank-accounts" options={{ headerShown: false }} />
        <Stack.Screen name="bank-import" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ headerShown: false }} />
        {/* ── Phase 2 ── */}
        <Stack.Screen name="role-change" options={{ headerShown: false }} />
        <Stack.Screen name="sars-dates" options={{ headerShown: false }} />
        <Stack.Screen name="my-irp5s" options={{ headerShown: false }} />
          <Stack.Screen name="travel-check" options={{ headerShown: false }} />
          <Stack.Screen name="travel-claim" options={{ headerShown: false }} />
          <Stack.Screen name="deductions" options={{ headerShown: false }} />
          <Stack.Screen name="retirement-medical" options={{ headerShown: false }} />
          <Stack.Screen name="home-office-check" options={{ headerShown: false }} />
          <Stack.Screen name="donations" options={{ headerShown: false }} />
          <Stack.Screen name="working-abroad" options={{ headerShown: false }} />
          <Stack.Screen name="tax-break" options={{ headerShown: false }} />
          <Stack.Screen name="turnover-check" options={{ headerShown: false }} />
          <Stack.Screen name="turnover-register" options={{ headerShown: false }} />
          <Stack.Screen name="sars-guide" options={{ headerShown: false }} />
          <Stack.Screen name="turnover-tax-summary" options={{ headerShown: false }} />
          <Stack.Screen name="bad-debt" options={{ headerShown: false }} />
          <Stack.Screen name="rental-properties" options={{ headerShown: false }} />
          <Stack.Screen name="rental-property" options={{ headerShown: false }} />
          <Stack.Screen name="rental-entry" options={{ headerShown: false }} />
          <Stack.Screen name="owner-loans" options={{ headerShown: false }} />
          <Stack.Screen name="owner-loan" options={{ headerShown: false }} />
          <Stack.Screen name="things-sold" options={{ headerShown: false }} />
          <Stack.Screen name="staff-certificates" options={{ headerShown: false }} />
          <Stack.Screen name="balance-sheet" options={{ headerShown: false }} />
          <Stack.Screen name="thing-sold" options={{ headerShown: false }} />
        <Stack.Screen
          name="notifications-settings"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="security-settings"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="help-support" options={{ headerShown: false }} />
        {/* ── Paywall ── */}
        <Stack.Screen
          name="paywall-upgrade"
          // A normal screen, not a modal, so the bottom tab bar stays visible.
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="subscription-manage"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="access-blocked"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="account-pending-deletion"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="delete-account-confirm"
          options={{ headerShown: false }}
        />
        {/* ── Utility ── */}
        <Stack.Screen
          name="success-confirmation"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="loading-skeleton"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="empty-state-no-expenses"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="empty-state-no-reports"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="error-generic" options={{ headerShown: false }} />
        <Stack.Screen
          name="error-no-internet"
          options={{ headerShown: false }}
        />
      </Stack>
      <StatusBar style="auto" />
      {/* App-wide in-app notices (replaces native Alert.alert) */}
      <NoticeHost />
    </ThemeProvider>
    {!splashDone &&
      (ANIMATED_SPLASH ? (
        <AnimatedSplash ready={sessionReady} onDone={() => setSplashDone(true)} />
      ) : (
        <InlineSplash opacity={splashOpacity} />
      ))}
    </View>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);
