// Dynamic config so secrets (e.g. Google Maps API key) can be injected via
// EAS secrets or a local .env without ever appearing in source control.
// This is the sole Expo config file — do not reintroduce app.json alongside it.

// Meta (Facebook) SDK for ad attribution: install / activation events and the
// $fbAnonId RevenueCat forwards with purchases (Meta integration). Only added
// when both values are set (EAS env), so a build without them still works.
// No iOS App Tracking Transparency prompt: Android carries the attribution.
const FB_APP_ID = process.env.FB_APP_ID;
const FB_CLIENT_TOKEN = process.env.FB_CLIENT_TOKEN;
const facebookPlugin =
  FB_APP_ID && FB_CLIENT_TOKEN
    ? [
        [
          "react-native-fbsdk-next",
          {
            appID: FB_APP_ID,
            clientToken: FB_CLIENT_TOKEN,
            displayName: "MyExpense",
            scheme: `fb${FB_APP_ID}`,
            isAutoInitEnabled: true,
            autoLogAppEventsEnabled: true,
            advertiserIDCollectionEnabled: true,
            iosUserTrackingPermission: false,
          },
        ],
      ]
    : [];

// Same test as lib/featureFlags.ts: any Phase 2 flag turns on the roles
// foundations, which is where the opening screen belongs.
const PHASE2_BUILD = /phase2_(roles|employee|company)/.test(
  process.env.EXPO_PUBLIC_PHASE2_FLAGS ?? "",
);

/** @type {import('expo/config').ExpoConfig} */
const config = {
  name: "MyExpense",
  slug: "MyExpense",
  version: "1.2.36",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "myexpense",
  ios: {
    supportsTablet: true,
    requiresFullScreen: true,
    bundleIdentifier: "co.za.myexpense",
    googleServicesFile: process.env.GOOGLE_SERVICES_PLIST ?? "./GoogleService-Info.plist",
    buildNumber: "125",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription:
        "MyExpense uses the camera to scan receipts for expense records.",
      NSPhotoLibraryUsageDescription:
        "MyExpense accesses your photo library to import receipt images.",
      NSFaceIDUsageDescription:
        "MyExpense uses Face ID to secure access to your financial data.",
      NSLocationWhenInUseUsageDescription:
        "MyExpense records the GPS coordinates of your trip's start and end points when you start and stop mileage tracking, so it can calculate the distance travelled for your SARS business mileage deduction. Location is only recorded while you are actively tracking a trip.",
      UIBackgroundModes: ["remote-notification"],
      LSApplicationQueriesSchemes: ["myexpense"],
      // Overrides Expo's default (['armv7'], a legacy 32-bit requirement).
      // That stale value is a known cause of "will not install on the
      // device used in review" rejections on newer Apple Silicon devices.
      UIRequiredDeviceCapabilities: ["arm64"],
    },
  },
  android: {
    package: "co.za.myexpense.myapp",
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    versionCode: 82,
    config: {
      googleMaps: {
        apiKey: process.env.GOOGLE_MAPS_API_KEY,
      },
    },
    adaptiveIcon: {
      foregroundImage: "./assets/images/adaptive-icon.png",
      backgroundColor: "#FFFFFF",
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "myexpense" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: "https",
            host: "www.myexpense.co.za",
            pathPrefix: "/auth/callback",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
    permissions: [
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
    ],
  },
  web: {
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-router",
    [
      "expo-build-properties",
      {
        android: {
          enableProguardInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
        // React Native Firebase needs Firebase linked as static frameworks.
        ios: {
          useFrameworks: "static",
        },
      },
    ],
    // Firebase Analytics (GA4), see lib/analytics.ts. Pinned to RNFB 26:
    // Firebase iOS 12 still ships via CocoaPods, which static frameworks need
    // (disableSPM). RNFB 27 / Firebase 13 is SPM-only and needs dynamic ones.
    // withoutAdIdSupport leaves out IDFA collection, so no App Tracking
    // Transparency prompt is needed (matches the Meta setup above).
    ["@react-native-firebase/app", { ios: { disableSPM: true } }],
    ["@react-native-firebase/analytics", { ios: { withoutAdIdSupport: true } }],
    // RNFB 26's plugin can't find the SDK 58 scene-based AppDelegate, so this
    // adds FirebaseApp.configure() itself. See the file for details.
    "./plugins/withFirebaseSceneConfigure",
    // Phase 2 builds (the "phase2" EAS profile sets EXPO_PUBLIC_PHASE2_FLAGS)
    // hand over to the animated opening screen (AS, components/AnimatedSplash):
    // the native splash is plain cream with no image so nothing jumps. Store
    // builds keep today's logo splash.
    [
      "expo-splash-screen",
      PHASE2_BUILD
        ? { backgroundColor: "#F1EDE2" }
        : {
            image: "./assets/images/splash-icon.png",
            imageWidth: 211,
            resizeMode: "contain",
            backgroundColor: "#F2EDE3",
          },
    ],
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "MyExpense records the GPS coordinates of your trip's start and end points when you start and stop mileage tracking, so it can calculate the distance travelled for your SARS business mileage deduction. Location is only recorded while you are actively tracking a trip.",
      },
    ],
    "expo-font",
    "expo-secure-store",
    [
      "expo-notifications",
      {
        icon: "./assets/images/adaptive-icon.png",
        color: "#2B2B7A",
        defaultChannel: "default",
      },
    ],
    "expo-web-browser",
    "expo-apple-authentication",
    "@react-native-community/datetimepicker",
    ...facebookPlugin,
    [
      "@sentry/react-native/expo",
      {
        url: "https://sentry.io/",
        project: "react-native",
        organization: "myexpense",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    router: {},
    // Read by lib/metaAttribution.ts: never call the Meta SDK when the plugin
    // (and so its native initialisation) is absent from this build.
    facebookEnabled: facebookPlugin.length > 0,
    eas: {
      projectId: "3cc2675f-d248-4f36-ba9b-401f7d55d8be",
    },
  },
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: "https://u.expo.dev/3cc2675f-d248-4f36-ba9b-401f7d55d8be",
    // Explicit even though it's the SDK default: check for a JS-only OTA
    // update on every cold start, download it in the background, and apply
    // it silently on the NEXT cold start — never mid-session. Publish via
    // `eas update` for changes that don't touch native code/config; use
    // `eas build` (which requires a store review) for anything that does.
    checkAutomatically: "ON_LOAD",
  },
};

module.exports = { expo: config };
