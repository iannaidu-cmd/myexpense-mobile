import { Platform } from "react-native";
import Purchases, { LOG_LEVEL } from "react-native-purchases";
import { linkMetaToRevenueCat } from "./metaAttribution";

// ─── RevenueCat configuration ─────────────────────────────────────────────────
// Keys are injected via .env:
//   EXPO_PUBLIC_REVENUECAT_IOS_KEY     — "appl_..." key from RevenueCat dashboard
//   EXPO_PUBLIC_REVENUECAT_ANDROID_KEY — "goog_..." key from RevenueCat dashboard
//
// Call configurePurchases() once at app launch (inside RootLayout useEffect),
// AFTER the user ID is known so RevenueCat can link purchases to the account.
// ─────────────────────────────────────────────────────────────────────────────

const IOS_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? "";
const ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? "";

let _configured = false;

export function configurePurchases(userId?: string) {
  if (_configured) {
    // If user ID changes (sign-in/sign-out), update the app user ID
    // Re-attach Meta attribution to whichever RevenueCat user is now current.
    if (userId) {
      Purchases.logIn(userId).then(linkMetaToRevenueCat).catch(console.warn);
    } else {
      // Also reached with nobody signed in when the root layout mounts again
      // in a process that is still running (Android reopening the app).
      // logOut on an anonymous user fails with code 22, so skip it then.
      Purchases.isAnonymous()
        .then((anonymous) =>
          anonymous ? undefined : Purchases.logOut().then(linkMetaToRevenueCat),
        )
        .catch(console.warn);
    }
    return;
  }

  const apiKey = Platform.OS === "ios" ? IOS_KEY : ANDROID_KEY;

  if (!apiKey) {
    console.warn(
      "[RevenueCat] API key not set. Add EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY to .env",
    );
    return;
  }

  if (__DEV__) {
    Purchases.setLogLevel(LOG_LEVEL.DEBUG);
  }

  Purchases.configure({ apiKey, appUserID: userId ?? null });
  _configured = true;
  linkMetaToRevenueCat();
}
