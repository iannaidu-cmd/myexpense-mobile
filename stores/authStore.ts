import AsyncStorage from "@react-native-async-storage/async-storage";
import { expenseService } from "@/services/expenseService";
import { incomeService } from "@/services/incomeService";
import { profileService } from "@/services/profileService";
import { supabase, setVerifierWriteHook } from "@/lib/supabase";
import { ACTIVE_TAX_YEAR } from "@/types/database";
import { create } from "zustand";
import { deriveProfileFlags, SIGNED_OUT_FLAGS, type ProfileFlags, type ProfileRow } from "@/lib/accessFlags";
import { TERMS_VERSION } from "@/constants/legal";
import { isEarningType, PENDING_EARNING_TYPE_KEY, workTypeForEarningType, type EarningType } from "@/lib/roles";
import * as Application from "expo-application";
import { Platform } from "react-native";
import { getBiometricSession, isBiometricEnabled, saveBiometricSession } from "@/services/biometricService";
import * as Sentry from "@sentry/react-native";
import { setActiveCompanyId } from "@/lib/workspace";

// @supabase/supabase-js derives the storage key from the project URL:
// sb-{project-ref}-auth-token  →  sb-{project-ref}-auth-token-code-verifier
const _projectRef = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
const SUPABASE_CV_KEY = `sb-${_projectRef}-auth-token-code-verifier`;
// Where auth-js keeps the session (and, separately, the user) on this device.
const SUPABASE_SESSION_KEY = `sb-${_projectRef}-auth-token`;

// The Face ID / fingerprint copy of the session lives in the keychain. Supabase
// rotates the refresh token on every refresh, so the copy must follow each
// rotation or it goes stale within the hour and Face ID sign-in fails.
function syncBiometricSession(email: string, accessToken: string, refreshToken: string) {
  isBiometricEnabled()
    .then((on) => (on ? saveBiometricSession(email, accessToken, refreshToken) : undefined))
    .catch(() => {});
}
// Backup key outside Supabase's namespace. In auth-js v2.105+, _removeSession()
// deletes the verifier when the temporary unconfirmed session expires. We save
// a copy here so auth/callback can restore it before the PKCE exchange.
export const SUPABASE_CV_BACKUP_KEY = `myexpense-pkce-verifier-backup`;

// In-memory verifier, survives _removeSession() and initialise() restoring
// stale values from previous sessions into SUPABASE_CV_KEY.
// Cleared after a successful exchange or sign-out.
let _memPkceVerifier: string | null = null;
export function getMemPkceVerifier() { return _memPkceVerifier; }
export function clearMemPkceVerifier() { _memPkceVerifier = null; }

// auth-js's setItemAsync wraps values in JSON.stringify before calling
// storage.setItem, so the raw bytes in AsyncStorage are '"verifierXxx"' (with
// surrounding double-quotes). We must JSON.parse to get the actual verifier
// string. Without this, every code_verifier sent to Supabase included extra
// quotes and never matched the stored challenge → permanent bad_code_verifier.
function parseStoredVerifier(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : raw;
  } catch {
    return raw;
  }
}

// Register a storage-level hook so we capture the verifier the instant auth-js
// writes it, covers signUp(), resend(), and any future PKCE flow. More
// reliable than reading CV_KEY after-the-fact (no timing or ordering concerns).
setVerifierWriteHook((rawValue) => {
  const verifier = parseStoredVerifier(rawValue);
  _memPkceVerifier = verifier;
  // Store the already-parsed value so AsyncStorage.getItem reads it back cleanly
  // (no extra JSON layer).
  AsyncStorage.setItem(SUPABASE_CV_BACKUP_KEY, verifier).catch(() => {});
});

// Fire-and-forget: populate the query cache in parallel with auth so screens
// load instantly once the splash fades.
function prefetchUserData(userId: string): void {
  expenseService.getTotals(userId, ACTIVE_TAX_YEAR).catch(() => {});
  expenseService.getExpenses(userId, ACTIVE_TAX_YEAR).catch(() => {});
  expenseService.getRecentExpenses(userId, 5).catch(() => {});
  incomeService.getTotals(userId, ACTIVE_TAX_YEAR).catch(() => {});
  incomeService.getRecentIncome(userId, 5, ACTIVE_TAX_YEAR).catch(() => {});
  profileService.getProfile(userId).catch(() => {});
}

// ─── Auth Store ───────────────────────────────────────────────────────────────
// Wired to Supabase Auth. Import and use in any screen with:
//   const { user, isAuthenticated, signIn, signUp, signOut } = useAuthStore();
// ─────────────────────────────────────────────────────────────────────────────

interface AuthUser {
  id: string;
  email: string;
}

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isInitialised: boolean;
  hasCompletedOnboarding: boolean;
  isDevUser: boolean;
  /** Decides feature ACCESS: dev users, active promos and paid subscriptions.
   *  Never use it to decide whether to offer an upgrade; use hasPaidSubscription. */
  isPremium: boolean;
  /** True when the profile has a paid plan ("pro" or "business") whose grace
   *  period hasn't run out. Decides whether to offer an upgrade. */
  hasPaidSubscription: boolean;
  /** True during the free sign-up promo: promo active, no paid plan, not a dev user. */
  isPromo: boolean;
  /** Pro through a company plan: Growth owner, or anyone on Plus. */
  hasCompanyPro: boolean;
  /** When the promo ends (ISO), or null if there is none. */
  promoExpiresAt: string | null;
  /** True when a paid subscription's renewal failed 7+ days ago and hasn't recovered. */
  isAccessBlocked: boolean;
  /** ISO timestamp of an unresolved billing issue still within its grace period, null otherwise. */
  billingIssueDetectedAt: string | null;
  /** When the user requested account deletion, null if no pending request. */
  deletionRequestedAt: string | null;
  /** True while a deletion request is pending (i.e. deletionRequestedAt is set). */
  isPendingDeletion: boolean;
  /** Accepted the current terms (constants/legal.ts TERMS_VERSION). */
  termsAccepted: boolean;
  /** The profile loaded, so termsAccepted can be trusted. */
  termsKnown: boolean;
  /** Accepted an older version of the terms. */
  acceptedOlderTerms: boolean;
  /** True when the profile has no work type yet. Work type decides which tax
   *  rules apply, and only Profile setup / My profile can set it. */
  needsProfileSetup: boolean;
  /** How they earn: decides Home, the tab bar and SARS dates (lib/roles.ts). */
  earningType: EarningType;
  hasSideIncome: boolean;
  /** Phase 2: a company owner also paid a salary by the company. */
  paidByOwnCompany: boolean;
  pendingEmailVerification: string | null;

  initialise: () => Promise<void>;
  completeOnboarding: () => void;
  /** Saves how they earn, with the matching work_type (lib/roles.ts). Never
   *  deletes records; only what is shown changes. Callers re-sync vehicle wear
   *  & tear afterwards, since work_type decides it. */
  setEarningType: (t: EarningType) => Promise<void>;
  refreshPremiumStatus: () => Promise<void>;
  /** B10: "I also earn on the side" on the Me tab. Adds the Side income card,
   *  the provisional tax dates and the side income in the estimate. */
  setSideIncome: (on: boolean) => Promise<void>;
  /** "My company pays me a salary" on the Me tab, for company owners. Their
   *  own side then works like an employee's (lib/roles.ts sideRole). */
  setPaidByOwnCompany: (on: boolean) => Promise<void>;
  /** Signs in from a session written outside auth-js (app/auth/callback.tsx).
   *  No onAuthStateChange event fires for those, so the profile is loaded here. */
  finishSignIn: (id: string, email: string) => Promise<void>;
  acceptTerms: () => Promise<void>;
  requestAccountDeletion: () => Promise<void>;
  cancelAccountDeletion: () => Promise<void>;
  signUp: (email: string, password: string, fullName?: string) => Promise<void>;
  clearPendingEmailVerification: () => void;
  resendVerification: (email: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
}

// GRACE_PERIOD_DAYS moved to lib/accessFlags.ts; re-exported for existing imports.
export { GRACE_PERIOD_DAYS } from "@/lib/accessFlags";

// ─── Terms consent ────────────────────────────────────────────────────────────
// The sign-up screen won't continue until "I agree to the Terms" is ticked,
// but there's no session yet at that point (email sign-ups wait for the
// confirmation link; OAuth hasn't returned), so the profile can't be written.
// The tick time is parked on the device and written to
// profiles.terms_accepted_at once the account is signed in. Expires after 7
// days so an abandoned sign-up can't later be credited to a different account.
const PENDING_TERMS_KEY = "pendingTermsConsentAt";
const PENDING_TERMS_TTL_MS = 7 * 86_400_000;

export async function notePendingTermsConsent(): Promise<void> {
  await AsyncStorage.setItem(PENDING_TERMS_KEY, new Date().toISOString()).catch(() => {});
}

// A dated record of every acceptance, one row per user per terms version, so
// there is proof of what each person agreed to and when. Never throws: the
// profile update is what unlocks the app, this row is the evidence trail.
async function logTermsAcceptance(userId: string, acceptedAt: string, source: "sign_up" | "terms_screen") {
  try {
    await supabase.from("terms_acceptances").insert({
      user_id: userId,
      terms_version: TERMS_VERSION,
      accepted_at: acceptedAt,
      source,
      platform: Platform.OS,
      app_version: Application.nativeApplicationVersion ?? null,
    });
  } catch {
    // ignore, see above
  }
}

/** Writes a parked sign-up consent to the profile. Resolves true if it did. */
async function recordPendingTermsConsent(userId: string): Promise<boolean> {
  const at = await AsyncStorage.getItem(PENDING_TERMS_KEY).catch(() => null);
  if (!at) return false;
  if (!(Date.now() - Date.parse(at) <= PENDING_TERMS_TTL_MS)) {
    await AsyncStorage.removeItem(PENDING_TERMS_KEY).catch(() => {});
    return false;
  }
  const { error } = await supabase
    .from("profiles")
    .update({ terms_accepted_at: at, terms_version: TERMS_VERSION })
    .eq("id", userId)
    .is("terms_accepted_at", null);
  if (error) return false; // keep it parked and retry on the next sign-in/launch
  await AsyncStorage.removeItem(PENDING_TERMS_KEY).catch(() => {});
  await logTermsAcceptance(userId, at, "sign_up");
  return true;
}

// ─── Earning type: never show the wrong role ──────────────────────────────────
// Home, the tab bar and the add menu all follow earningType, so three things
// keep it right:
//   * a profile that didn't load (offline, a slow launch, a failed token
//     refresh) keeps the role already shown, or the one remembered for this
//     account on this device, instead of falling back to self-employed;
//   * a role saved while a profile load was in flight (the welcome screen
//     choice saved on first sign-in) isn't overwritten by that older row;
//   * the welcome screen choice is used straight away for an account that
//     hasn't picked yet, while ProfileSetupPrompt (app/_layout.tsx) saves it.
const earningCacheKey = (userId: string) => `@myexpense:earning_type:${userId}`;
let earningTypeWrites = 0;
// One sign-in per account at a time: auth-js's SIGNED_IN event, the password
// screen, fingerprint sign-in and the Google callback can all arrive together.
const signInRuns = new Map<string, Promise<void>>();

// ─── Helper: fetch premium status from profiles ───────────────────────────────
// The rules themselves live in lib/accessFlags.ts (unit tested).
async function fetchPremiumStatus(userId: string): Promise<Partial<ProfileFlags>> {
  const writesAtStart = earningTypeWrites;
  const { data } = await supabase
    .from("profiles")
    .select(
      "is_dev_user, subscription, terms_accepted_at, terms_version, promo_expires_at, billing_issue_detected_at, deletion_requested_at, work_type, earning_type, has_side_income, paid_by_own_company"
    )
    .eq("id", userId)
    .single();
  let row: ProfileRow | null = data ?? null;
  // A new account that ticked "I agree" on sign-up: write that consent before
  // the flags are worked out, so the terms screen never flashes up for them.
  if (row && !row.terms_accepted_at && (await recordPendingTermsConsent(userId))) {
    row = { ...row, terms_accepted_at: new Date().toISOString(), terms_version: TERMS_VERSION };
  }
  if (row && !isEarningType(row.earning_type)) {
    const pending = await AsyncStorage.getItem(PENDING_EARNING_TYPE_KEY).catch(() => null);
    if (isEarningType(pending)) row = { ...row, earning_type: pending };
  }
  // Pro through a company plan (Growth owner, or anyone on Plus). Asked only
  // when the profile loaded; a failed call counts as no company Pro.
  const companyPro = row
    ? await Promise.resolve(supabase.rpc("has_company_pro")).then(({ data: on }) => on === true, () => false)
    : false;
  const flags: Partial<ProfileFlags> = deriveProfileFlags(row, Date.now(), companyPro);
  if (!row) {
    const remembered = await AsyncStorage.getItem(earningCacheKey(userId)).catch(() => null);
    const pending = await AsyncStorage.getItem(PENDING_EARNING_TYPE_KEY).catch(() => null);
    if (isEarningType(remembered)) flags.earningType = remembered;
    else if (isEarningType(pending)) flags.earningType = pending;
    else delete flags.earningType;
    delete flags.hasSideIncome; // keep what is shown
  } else if ((row.earning_type || row.work_type) && flags.earningType) {
    AsyncStorage.setItem(earningCacheKey(userId), flags.earningType).catch(() => {});
  }
  if (earningTypeWrites !== writesAtStart) {
    delete flags.earningType;
    delete flags.needsProfileSetup;
  }
  return flags;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isInitialised: false,
  hasCompletedOnboarding: false,
  ...SIGNED_OUT_FLAGS,
  pendingEmailVerification: null,

  // ── Initialise: restore session on app launch ─────────────────────────────
  initialise: async () => {
    try {
      // Snapshot the PKCE verifier BEFORE getSession() runs. getSession() may
      // call _removeSession() internally if the stored refresh token is stale,
      // which deletes the verifier key before we can read it.
      const savedVerifier = await AsyncStorage.getItem(SUPABASE_CV_KEY).catch(() => null);

      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      // Restore verifier if getSession() wiped it during a refresh failure.
      if (savedVerifier) {
        const stillPresent = await AsyncStorage.getItem(SUPABASE_CV_KEY).catch(() => null);
        if (!stillPresent) {
          await AsyncStorage.setItem(SUPABASE_CV_KEY, savedVerifier).catch(() => {});
        }
      }

      if (error) {
        // Stale or rotated refresh token, wipe local storage so the next
        // launch starts clean, but restore the verifier so an in-progress
        // OAuth flow (app killed mid-flow, relaunched from deep link) can
        // still complete its exchange.
        await supabase.auth.signOut({ scope: "local" });
        if (savedVerifier) {
          await AsyncStorage.setItem(SUPABASE_CV_KEY, savedVerifier).catch(() => {});
        }
        set({ isInitialised: true });
      } else if (session?.user) {
        // Start pre-fetching data in parallel with fetchPremiumStatus so the
        // query cache is warm by the time the splash fades.
        prefetchUserData(session.user.id);
        const flags = await fetchPremiumStatus(session.user.id);
        set({
          user: { id: session.user.id, email: session.user.email ?? "" },
          isAuthenticated: true,
          isInitialised: true,
          ...flags,
        });
      } else {
        set({ isInitialised: true });
      }

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        // INITIAL_SESSION fires immediately on registration and duplicates the
        // getSession() call above, skip it to avoid a double state update.
        if (event === 'INITIAL_SESSION') return;
        // Event names only (no tokens), so an unexpected sign-out can be traced.
        Sentry.addBreadcrumb({ category: "auth", message: event, data: { hasSession: !!session } });
        if (session && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) {
          syncBiometricSession(session.user.email ?? "", session.access_token, session.refresh_token);
        }
        if (session?.user) {
          // Guard: only authenticate if the email is confirmed (or there is no
          // email, e.g. anonymous / OAuth without email). When email
          // confirmation is required, Supabase fires SIGNED_IN with a
          // temporary session before the user confirms, then fires SIGNED_OUT
          // moments later. Without this check that cycle sends the user to
          // /(tabs) then immediately back to onboarding.
          const emailConfirmed =
            !session.user.email || !!session.user.email_confirmed_at;

          const current = useAuthStore.getState();
          const alreadyIn = current.isAuthenticated && current.user?.id === session.user.id;
          if (emailConfirmed && !alreadyIn) {
            // A new sign-in: Home must open on the right role, so don't mark
            // them signed in until the profile (or the role remembered on
            // this device) is known. Not awaited: auth-js awaits this
            // callback, and the profile query needs the lock it holds.
            prefetchUserData(session.user.id);
            useAuthStore.getState().finishSignIn(session.user.id, session.user.email ?? "").catch(() => {});
          } else if (emailConfirmed) {
            prefetchUserData(session.user.id);
            // Already signed in (token refresh etc.): keep what is shown and
            // refresh the flags in the background.
            // (auth-js v2 awaits every onAuthStateChange callback, so any
            //  await here delays signInWithPassword returning to the caller.)
            set({
              user: { id: session.user.id, email: session.user.email ?? "" },
              isAuthenticated: true,
              pendingEmailVerification: null,
            });
            fetchPremiumStatus(session.user.id)
              .then((flags) => set(flags))
              .catch(() => {});
          } else {
            // Email not yet confirmed, keep as pending, don't authenticate.
            set({ pendingEmailVerification: session.user.email ?? null });
          }
        } else {
          set({
            user: null,
            isAuthenticated: false,
            ...SIGNED_OUT_FLAGS,
          });
        }
      });
      // subscription intentionally kept alive for app lifetime
    } catch {
      set({ isInitialised: true });
    }
  },

  completeOnboarding: () => set({ hasCompletedOnboarding: true }),

  setEarningType: async (t) => {
    const { user } = get();
    if (!user) return;
    earningTypeWrites++;
    const profile = await profileService.getProfile(user.id);
    await profileService.updateProfile(user.id, {
      earning_type: t,
      work_type: workTypeForEarningType(t, profile?.work_type),
    });
    earningTypeWrites++; // also covers loads that started during the save
    AsyncStorage.setItem(earningCacheKey(user.id), t).catch(() => {});
    set({ earningType: t, needsProfileSetup: false });
  },

  // ── Refresh premium status (call after PayFast payment completes) ─────────
  refreshPremiumStatus: async () => {
    const { user } = get();
    if (!user) return;
    const flags = await fetchPremiumStatus(user.id);
    set(flags);
  },

  setSideIncome: async (on) => {
    const { user } = get();
    if (!user) return;
    await profileService.updateProfile(user.id, { has_side_income: on });
    set({ hasSideIncome: on });
  },

  setPaidByOwnCompany: async (on) => {
    const { user } = get();
    if (!user) return;
    await profileService.updateProfile(user.id, { paid_by_own_company: on });
    set({ paidByOwnCompany: on });
  },

  // Every sign-in (password, Google, Apple, Facebook, fingerprint, email
  // link) ends here, so Home never opens on the self-employed default before
  // the profile has loaded. See signInOnce below.
  finishSignIn: (id, email) => {
    const running = signInRuns.get(id);
    if (running) return running;
    const run = signInOnce(id, email).finally(() => signInRuns.delete(id));
    signInRuns.set(id, run);
    return run;
  },

  // ── Request account deletion (starts the 30-day grace period) ─────────────
  requestAccountDeletion: async () => {
    const { user } = get();
    if (!user) return;
    const now = new Date().toISOString();
    const { error } = await supabase
      .from("profiles")
      .update({ deletion_requested_at: now })
      .eq("id", user.id);
    if (error) throw new Error(error.message);
    set({ deletionRequestedAt: now, isPendingDeletion: true });
  },

  // ── Cancel a pending account deletion ──────────────────────────────────────
  cancelAccountDeletion: async () => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase
      .from("profiles")
      .update({ deletion_requested_at: null })
      .eq("id", user.id);
    if (error) throw new Error(error.message);
    set({ deletionRequestedAt: null, isPendingDeletion: false });
  },

  acceptTerms: async () => {
    const { user } = get();
    if (!user) return;
    const now = new Date().toISOString();
    // Plain update without .select().single(), avoids PGRST116 when the profile
    // row doesn't exist yet (new OAuth users whose trigger hasn't run).
    // 0 rows affected = no error; the in-memory flag is enough to ungate the UI.
    const { error } = await supabase
      .from("profiles")
      .update({ terms_accepted_at: now, terms_version: TERMS_VERSION })
      .eq("id", user.id);
    if (error) throw new Error(error.message);
    await logTermsAcceptance(user.id, now, "terms_screen");
    set({ termsAccepted: true, acceptedOlderTerms: false });
  },

  // ── Sign Up ───────────────────────────────────────────────────────────────
  signUp: async (email, password, fullName) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        ...(fullName ? { data: { full_name: fullName } } : {}),
        emailRedirectTo: "https://www.myexpense.co.za/auth/callback",
      },
    });
    if (error) throw new Error(error.message);

    if (data.user && fullName) {
      await supabase
        .from("profiles")
        .upsert({ id: data.user.id, full_name: fullName })
        .eq("id", data.user.id);
    }

    // Belt-and-suspenders: the storage proxy hook already captured the verifier
    // the instant auth-js wrote it, but we also read it here in case the hook
    // fired for a different key or timing edge-case.
    const _rawVerifier = await AsyncStorage.getItem(SUPABASE_CV_KEY).catch(() => null);
    if (_rawVerifier) {
      const _verifier = parseStoredVerifier(_rawVerifier);
      _memPkceVerifier = _verifier;
      await AsyncStorage.setItem(SUPABASE_CV_BACKUP_KEY, _verifier).catch(() => {});
    }

    // When email confirmation is required, session is null. Set
    // pendingEmailVerification so AuthGate routes to the verification screen.
    if (data.user && data.session) {
      const flags = await fetchPremiumStatus(data.user.id);
      set({
        user: { id: data.user.id, email: data.user.email ?? "" },
        isAuthenticated: true,
        ...flags,
        pendingEmailVerification: null,
      });
    } else if (data.user) {
      set({ pendingEmailVerification: email });
    }
  },

  clearPendingEmailVerification: () => set({ pendingEmailVerification: null }),

  // ── Resend verification email ─────────────────────────────────────────────
  resendVerification: async (email) => {
    await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: "https://www.myexpense.co.za/auth/callback" },
    });
    // resend() generates a NEW PKCE verifier and stores it in CV_KEY.
    // The storage proxy hook captures it immediately, but also read manually
    // here as a belt-and-suspenders fallback (must JSON.parse the raw value).
    const _rawVerifier = await AsyncStorage.getItem(SUPABASE_CV_KEY).catch(() => null);
    if (_rawVerifier) {
      const _verifier = parseStoredVerifier(_rawVerifier);
      _memPkceVerifier = _verifier;
      await AsyncStorage.setItem(SUPABASE_CV_BACKUP_KEY, _verifier).catch(() => {});
    }
  },

  // ── Sign In ───────────────────────────────────────────────────────────────
  signIn: async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw new Error(error.message);
    // The SIGNED_IN event started finishSignIn; wait for that same run so the
    // sign-in screen only moves on once the role is known.
    if (data.user && data.session) {
      await get().finishSignIn(data.user.id, data.user.email ?? "");
    }
  },

  // ── Sign Out ──────────────────────────────────────────────────────────────
  signOut: async () => {
    _memPkceVerifier = null;
    // Back to the personal workspace so the next person never opens a company.
    setActiveCompanyId(null);
    // With Face ID / fingerprint sign-in on, the keychain holds this session so
    // "Sign in with Face ID" can restore it. supabase.auth.signOut() revokes it
    // on the server, which made every Face ID sign-in after signing out fail.
    // So sign out on this device only: auth-js reads the session from storage
    // each time, so removing it signs this device out without revoking it.
    const keepForBiometric =
      (await isBiometricEnabled().catch(() => false)) && !!(await getBiometricSession());
    if (keepForBiometric) {
      await AsyncStorage.multiRemove([SUPABASE_SESSION_KEY, `${SUPABASE_SESSION_KEY}-user`]).catch(() => {});
    } else {
      await supabase.auth.signOut();
    }
    set({
      user: null,
      isAuthenticated: false,
      ...SIGNED_OUT_FLAGS,
    });
  },

  // ── Reset Password (sends email) ────────────────────────────────────────
  // Deliberately bypasses supabase.auth.resetPasswordForEmail(): the client
  // is configured flowType: "pkce", so the SDK attaches a code_challenge to
  // every email-link request, including this one. A PKCE code can only be
  // redeemed by whoever holds the matching code_verifier, which lives only
  // in this exact app install's AsyncStorage, so a link opened on another
  // device or in a browser can never complete the exchange. A raw request to
  // /auth/v1/recover with no code_challenge makes GoTrue fall back to
  // issuing a real access_token/refresh_token pair directly on redirect -
  // self-contained bearer tokens any client can redeem, which is what makes
  // the website's cross-device/desktop reset form possible at all.
  resetPassword: async (email) => {
    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;
    const redirectTo = "https://www.myexpense.co.za/auth/reset-password";
    const response = await fetch(
      `${supabaseUrl}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: JSON.stringify({ email }),
      },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(
        body.error_description ?? body.msg ?? body.error ?? "Failed to send reset email.",
      );
    }
  },

  // ── Update Password (after reset) ────────────────────────────────────────
  updatePassword: async (newPassword) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  },
}));

// Shows the role remembered on this device (or the welcome screen choice)
// straight away, then waits up to 6 seconds for the profile before marking
// them signed in. A profile that arrives later is applied when it lands.
async function signInOnce(id: string, email: string): Promise<void> {
  const set = useAuthStore.setState;
  const remembered = await AsyncStorage.getItem(earningCacheKey(id)).catch(() => null);
  const pending = await AsyncStorage.getItem(PENDING_EARNING_TYPE_KEY).catch(() => null);
  const known = isEarningType(remembered) ? remembered : isEarningType(pending) ? pending : null;
  if (known) set({ earningType: known });

  // The first query can go out before the new session is read from storage
  // (it then comes back with no row), so try a few times.
  const load = async (): Promise<Partial<ProfileFlags>> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const flags = await fetchPremiumStatus(id).catch(() => ({} as Partial<ProfileFlags>));
      if (flags.termsKnown) return flags;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return {};
  };
  const loading = load();
  const first = await Promise.race([
    loading,
    new Promise<null>((r) => setTimeout(() => r(null), 6000)),
  ]);
  set({
    user: { id, email },
    isAuthenticated: true,
    pendingEmailVerification: null,
    ...(first ?? {}),
  });
  if (!first) {
    loading
      .then((flags) => {
        // Signed out (or switched account) while it was loading.
        if (useAuthStore.getState().user?.id === id) set(flags);
      })
      .catch(() => {});
  }
}
