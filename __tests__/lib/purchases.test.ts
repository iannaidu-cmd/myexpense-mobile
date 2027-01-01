// configurePurchases after RevenueCat is set up: signing out logs the
// RevenueCat user out, but never when that user is already anonymous
// (Sentry REACT-NATIVE-P breadcrumbs: "Called logOut but the current user
// is anonymous", code 22).

jest.mock("react-native-purchases", () => ({
  __esModule: true,
  default: {
    configure: jest.fn(),
    setLogLevel: jest.fn(),
    logIn: jest.fn(() => Promise.resolve({})),
    logOut: jest.fn(() => Promise.resolve({})),
    isAnonymous: jest.fn(),
  },
  LOG_LEVEL: { DEBUG: "DEBUG" },
}));
jest.mock("@/lib/metaAttribution", () => ({ linkMetaToRevenueCat: jest.fn() }));

const flush = () => new Promise((r) => setImmediate(r));

function load() {
  let mod: typeof import("@/lib/purchases");
  let Purchases: any;
  jest.isolateModules(() => {
    process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = "test_key";
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = "test_key";
    mod = require("@/lib/purchases");
    Purchases = require("react-native-purchases").default;
  });
  jest.clearAllMocks();
  return { configurePurchases: mod!.configurePurchases, Purchases };
}

describe("configurePurchases sign-out", () => {
  it("skips logOut when the RevenueCat user is anonymous", async () => {
    const { configurePurchases, Purchases } = load();
    configurePurchases(undefined); // launch with nobody signed in
    Purchases.isAnonymous.mockResolvedValue(true);
    configurePurchases(undefined); // root layout mounts again, still signed out
    await flush();
    expect(Purchases.isAnonymous).toHaveBeenCalled();
    expect(Purchases.logOut).not.toHaveBeenCalled();
  });

  it("still logs a signed-in user out of RevenueCat on sign-out", async () => {
    const { configurePurchases, Purchases } = load();
    configurePurchases("user-1");
    Purchases.isAnonymous.mockResolvedValue(false);
    configurePurchases(undefined);
    await flush();
    expect(Purchases.logOut).toHaveBeenCalledTimes(1);
  });
});
