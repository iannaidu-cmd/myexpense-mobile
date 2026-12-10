import { trackFunnel, trackFirstAction } from "@/services/funnelService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AnnouncementModal } from "@/components/AnnouncementModal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { InfoBanner } from "@/components/InfoBanner";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { SectionEyebrow } from "@/components/MXSection";
import { useNotice } from "@/components/useNotice";
import { VehiclePicker } from "@/components/VehiclePicker";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "@/components/maps";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import { TRIP_PURPOSES, WORK_TRIP_PURPOSES } from "@/constants/tripPurposes";
import { NewTripSheet } from "@/components/NewTripSheet";
import { isEnabled } from "@/lib/featureFlags";
import { effectiveEarningType } from "@/lib/roles";
import { localISODate } from "@/lib/dateInput";
import { taxYearForDate } from "@/lib/taxRules";
import { addressForCoords } from "@/lib/tripAddress";
import { validateTripReason } from "@/lib/validation";
import { vehicleClaimNote, waitingForLogbook } from "@/lib/vehicleClaim";
import { expenseService } from "@/services/expenseService";
import { mileageService } from "@/services/mileageService";
import { loadVehicleLogbook } from "@/services/vehicleLogbookService";
import { useAuthStore } from "@/stores/authStore";
import { useExpenseStore } from "@/stores/expenseStore";
import { useMayTrackTrips, useTravelCheckStore } from "@/stores/travelCheckStore";
import { answeredFor, travelResult } from "@/lib/travelCheck";

import { activeVehicles, useVehicleStore, vehicleLabel } from "@/stores/vehicleStore";
import { colour, radius, space, typography } from "@/tokens";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StatusBar,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

// Phase 2: the New trip sheet design (components/NewTripSheet.tsx).
const NEW_TRIP_SHEET = isEnabled("phase2_roles");


// ─── Default map region — Johannesburg, SA ────────────────────────────────────
const DEFAULT_REGION = {
  latitude: -26.2041,
  longitude: 28.0473,
  latitudeDelta: 0.15,
  longitudeDelta: 0.15,
};

// ─── Haversine distance ───────────────────────────────────────────────────────
function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatElapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

const platformShadow =
  Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 8,
    },
    android: { elevation: 4 },
    default: { boxShadow: "0 2px 8px rgba(0,0,0,0.10)" },
  }) ?? {};

const TRIP_STORAGE_KEY = "mx_trip_in_progress";
// The user + tax year the vehicle claim pop-up was last shown for, so it
// appears once per app session rather than on every visit.
let vehicleNoteShownFor: string | null = null;

type TripStatus = "idle" | "running" | "paused";
interface Coord {
  latitude: number;
  longitude: number;
}

export default function MileageTrackerScreen() {
  const router = useRouter();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();
  const { activeTaxYear } = useExpenseStore();
  const { notice, showNotice } = useNotice();

  const [premiumChecked, setPremiumChecked] = useState(false);
  const [tripLimitReached, setTripLimitReached] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);

  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);

  // Enforce the shared free-use cap (in total, never monthly) once premium status is known.
  // One "use" = one saved trip, counted directly off mileage_trips — no
  // separate log table needed, unlike bank import / ITR12 export, which
  // don't otherwise write a per-use row anywhere.
  // Fails open on a count-check error — a network blip shouldn't block a trip.
  useEffect(() => {
    if (!premiumChecked || !user || isPremium) return;
    countFreeUses(user.id)
      .then((count) => {
        if (count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "mileage", limit: FREE_USE_LIMIT, count });
          setTripLimitReached(true);
        }
      })
      .catch(() => {})
      .finally(() => setFreeCountChecked(true));
  }, [premiumChecked, isPremium, user]);
  // Premium users are ready as soon as we know they're premium; free users
  // once their use count is in. Sticky once open (set during render, not in
  // an effect), so a premium status change mid-session can't pull the screen
  // back to the spinner or, on mileage, stop a trip in progress.
  const [mileageGateReady, setMileageGateReady] = useState(false);
  if (!mileageGateReady && premiumChecked && !!user && (isPremium || freeCountChecked)) {
    setMileageGateReady(true);
  }

  const [status, setStatus] = useState<TripStatus>("idle");
  const [coords, setCoords] = useState<Coord[]>([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [startTime, setStartTime] = useState<Date | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [currentPos, setCurrentPos] = useState<Coord | null>(null);
  const [startPos, setStartPos] = useState<Coord | null>(null);
  const [saving, setSaving] = useState(false);

  const [showPurpose, setShowPurpose] = useState(false);
  const insets = useSafeAreaInsets();
  // Employees: trips only count with a travel allowance, mostly-commission pay
  // or a company car (the travel check). Everyone else can always track.
  const mayTrackTrips = useMayTrackTrips();
  const travelLoaded = useTravelCheckStore((s) => s.loadedFor != null);
  const travelAnswered = useTravelCheckStore((s) => answeredFor(s.answers, activeTaxYear));
  const travelAnswers = useTravelCheckStore((s) => s.answers);
  const earningType = useAuthStore((s) => s.earningType);
  // What the trips count towards, under the reason box on the New trip sheet.
  const claimLine = (() => {
    const employee = isEnabled("phase2_employee") && effectiveEarningType(earningType) === "employee";
    if (!employee) return "Work trips count towards your car claim";
    if (!answeredFor(travelAnswers, activeTaxYear)) return null;
    switch (travelResult(travelAnswers)) {
      case "claim": return "Work trips count towards your travel claim";
      case "company_car": return "Your logbook can lower the tax on your company car";
      case "km_only": return "Keep this log for your employer";
      default: return null;
    }
  })();
  const [selectedPurpose, setSelectedPurpose] = useState<{ key: string; label: string; itr12: string }>(
    NEW_TRIP_SHEET ? WORK_TRIP_PURPOSES[0] : TRIP_PURPOSES[0],
  );
  // The SARS "reason for the trip" — required (saved to mileage_trips.notes).
  const [tripNote, setTripNote] = useState("");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [startAddress, setStartAddress] = useState<string | null>(null);

  const { vehicles, load: loadVehicles } = useVehicleStore();
  const tripVehicles = activeVehicles(vehicles);
  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId) ?? null;

  // Ask for the vehicle as soon as the tracker opens if the account has none.
  // SARS needs one logbook per vehicle, and a trip can't be started without
  // one. Shown once per visit; it isn't shown if the vehicles couldn't be
  // loaded (e.g. offline), since we can't tell whether the account has one.
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const askedForVehicle = useRef(false);
  useEffect(() => {
    if (!user) return;
    loadVehicles(user.id, activeTaxYear)
      .then(() => {
        if (askedForVehicle.current) return;
        askedForVehicle.current = true;
        if (useVehicleStore.getState().vehicles.length === 0) setShowAddVehicle(true);
      })
      .catch(() => {});
  }, [user, activeTaxYear]);

  // Default to a vehicle once they're loaded — and to the newly added one
  // when the user adds a vehicle from the start-trip sheet.
  // Adjusted during render when the vehicle list or status changes, rather
  // than in an effect, so there's no extra render.
  const tripVehicleIds = tripVehicles.map((v) => v.id).join(",");
  const vehicleDefaultKey = `${tripVehicleIds}|${status}`;
  const [prevVehicleDefaultKey, setPrevVehicleDefaultKey] = useState<string | null>(null);
  if (vehicleDefaultKey !== prevVehicleDefaultKey) {
    setPrevVehicleDefaultKey(vehicleDefaultKey);
    if (
      status === "idle" &&
      !(selectedVehicleId && tripVehicles.some((v) => v.id === selectedVehicleId))
    ) {
      setSelectedVehicleId(tripVehicles.length ? tripVehicles[tripVehicles.length - 1].id : null);
    }
  }

  const [locationReady, setLocationReady] = useState(false);

  // Vehicle claim pop-up: how much of the vehicle costs is waiting for an
  // odometer reading, or that the claim is an estimate (lib/vehicleClaim.ts).
  // Shown here rather than on Home, once per app session per tax year, and
  // only when the screen is idle and no other notice is likely to be open.
  useEffect(() => {
    if (!user || !mileageGateReady || tripLimitReached || !locationReady || status !== "idle") return;
    const key = `${user.id}|${activeTaxYear}`;
    if (vehicleNoteShownFor === key) return;
    let cancelled = false;
    Promise.all([expenseService.getExpenses(user.id, activeTaxYear), loadVehicleLogbook(user.id, activeTaxYear)])
      .then(([rows, logbook]) => {
        if (cancelled || vehicleNoteShownFor === key) return;
        const message = vehicleClaimNote(rows, logbook, activeTaxYear);
        const active = activeVehicles(useVehicleStore.getState().vehicles);
        if (!message || active.length === 0) return;
        vehicleNoteShownFor = key;
        const waiting = waitingForLogbook(rows, logbook).count > 0;
        const target = active.find((v) => logbook.byVehicle[v.id] == null) ?? active[active.length - 1];
        showNotice({
          title: waiting ? "Vehicle costs not included yet" : "Your vehicle claim is an estimate",
          message,
          tone: "info",
          icon: "car.fill",
          confirmLabel: waiting ? "Add reading" : "Update reading",
          onConfirm: () => router.push({ pathname: "/vehicle-form", params: { id: target.id } }),
          cancelLabel: "Not now",
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, activeTaxYear, mileageGateReady, tripLimitReached, locationReady, status]);

  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  // Keep the screen on only while a trip is running. (useKeepAwake always
  // activates: an undefined tag just falls back to its own id, so the screen
  // stayed on while idle too.) Both calls can reject on Android when the
  // activity has gone, e.g. the app is closed mid-trip (Sentry REACT-NATIVE-N),
  // so the errors are caught: there's no screen left to keep awake.
  const tripRunning = status !== "idle";
  useEffect(() => {
    if (!tripRunning) return;
    activateKeepAwakeAsync("mileage-trip").catch(() => {});
    return () => {
      deactivateKeepAwake("mileage-trip").catch(() => {});
    };
  }, [tripRunning]);

  const mapRef = useRef<MapView>(null);
  const locationSub = useRef<Location.LocationSubscription | null>(null);
  const bgWatchRef = useRef<Location.LocationSubscription | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gpsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCoordRef = useRef<Coord | null>(null);
  const pausedKmRef = useRef(0);

  // ── Persist trip state so a restart/crash doesn't lose the drive ──────────
  useEffect(() => {
    if (status === "idle") return;
    AsyncStorage.setItem(TRIP_STORAGE_KEY, JSON.stringify({
      status,
      distanceKm,
      elapsed,
      startTime: startTime?.toISOString() ?? null,
      startPos,
      coords,
      selectedPurpose,
      tripNote,
      selectedVehicleId,
      startAddress,
    }));
  }, [status, distanceKm, elapsed, startTime, startPos, coords, selectedPurpose, tripNote, selectedVehicleId, startAddress]);

  // ── Restore in-progress trip on mount ────────────────────────────────────
  useEffect(() => {
    AsyncStorage.getItem(TRIP_STORAGE_KEY).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw);
        if (saved.status === "idle") return;
        setStatus("paused"); // always restore as paused — GPS sub was lost
        setDistanceKm(saved.distanceKm ?? 0);
        setElapsed(saved.elapsed ?? 0);
        setStartTime(saved.startTime ? new Date(saved.startTime) : null);
        setStartPos(saved.startPos ?? null);
        setCoords(saved.coords ?? []);
        if (saved.selectedPurpose) setSelectedPurpose(saved.selectedPurpose);
        setTripNote(saved.tripNote ?? "");
        setSelectedVehicleId(saved.selectedVehicleId ?? null);
        setStartAddress(saved.startAddress ?? null);
        pausedKmRef.current = saved.distanceKm ?? 0;
        showNotice({
          title: "We saved your trip",
          message: "The app closed while you were tracking, but your trip is safe. Tap Resume to carry on.",
          tone: "info",
          icon: "car.fill",
        });
      } catch {
        AsyncStorage.removeItem(TRIP_STORAGE_KEY);
      }
    });
  }, []);

  const clearSavedTrip = useCallback(() => {
    AsyncStorage.removeItem(TRIP_STORAGE_KEY);
  }, []);

  // ── Request location permission once the free-tier trip gate is resolved ──
  // Gated on mileageGateReady + !tripLimitReached so a free user who has
  // already used their 12 free uses (one shared allowance in total, never
  // reset; see constants/freeTier.ts) sees the limit-reached screen instead
  // and is never prompted for location access.
  // Declared before the GPS effect below, whose cleanup calls it.
  const stopTracking = useCallback(() => {
    locationSub.current?.remove();
    locationSub.current = null;
  }, []);

  useEffect(() => {
    if (!mileageGateReady || tripLimitReached) return;
    (async () => {
      try {
        const { status: perm } =
          await Location.requestForegroundPermissionsAsync();
        if (perm !== "granted") {
          showNotice({
            title: "Allow location to track trips",
            message: "MyExpense uses your location to measure your work trips for SARS. You can switch it on in your phone's settings.",
            icon: "mappin",
          });
          setLocationReady(true);
          return;
        }

        // Stage 1: try last-known position (instant — uses OS cache)
        try {
          const last = await Location.getLastKnownPositionAsync({ maxAge: 300_000 });
          if (last) {
            setCurrentPos({ latitude: last.coords.latitude, longitude: last.coords.longitude });
            setLocationReady(true);
            return;
          }
        } catch { /* no cached position — fall through */ }

        // Stage 2: watch for first fresh fix, clear watch once received
        try {
          bgWatchRef.current = await Location.watchPositionAsync(
            { accuracy: Location.Accuracy.Balanced, distanceInterval: 0, timeInterval: 2000 },
            (loc) => {
              setCurrentPos({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
              setLocationReady(true);
              bgWatchRef.current?.remove();
              bgWatchRef.current = null;
              if (gpsTimeoutRef.current) clearTimeout(gpsTimeoutRef.current);
            },
          );
        } catch { /* GPS unavailable */ }

        // Fallback: hide overlay after 20 s regardless so user can still start a trip
        gpsTimeoutRef.current = setTimeout(() => setLocationReady(true), 20_000);
      } catch {
        setLocationReady(true);
      }
    })();
    return () => {
      stopTracking();
      bgWatchRef.current?.remove();
      if (gpsTimeoutRef.current) clearTimeout(gpsTimeoutRef.current);
    };
  }, [mileageGateReady, tripLimitReached]);

  // ── Centre map on first GPS fix ──────────────────────────────────────────
  const hasAnimatedToUser = useRef(false);
  useEffect(() => {
    if (!currentPos || hasAnimatedToUser.current) return;
    hasAnimatedToUser.current = true;
    mapRef.current?.animateToRegion(
      {
        latitude: currentPos.latitude,
        longitude: currentPos.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      },
      800,
    );
  }, [currentPos]);

  // ── Elapsed timer ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (status === "running") {
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status]);

  // ── Location tracking ─────────────────────────────────────────────────────
  const startTracking = useCallback(async () => {
    lastCoordRef.current = currentPos;
    try {
      locationSub.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 10,
          timeInterval: 3000,
        },
        (loc) => {
          const newCoord: Coord = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
          };
          setCurrentPos(newCoord);
          setCoords((prev) => [...prev, newCoord]);
          if (lastCoordRef.current) {
            const delta = haversineKm(
              lastCoordRef.current.latitude,
              lastCoordRef.current.longitude,
              newCoord.latitude,
              newCoord.longitude,
            );
            setDistanceKm((d) => d + delta);
          }
          lastCoordRef.current = newCoord;
          mapRef.current?.animateToRegion(
            {
              latitude: newCoord.latitude,
              longitude: newCoord.longitude,
              latitudeDelta: 0.005,
              longitudeDelta: 0.005,
            },
            500,
          );
        },
      );
    } catch {
      showNotice({
        title: "Switch on your location",
        message: "Turn on location (GPS) on your phone, then start the trip again.",
        icon: "mappin",
      });
    }
  }, [currentPos]);

  // ── Controls ──────────────────────────────────────────────────────────────
  // Re-count before each new trip: the mount check runs once, so a free user
  // who saves a trip and starts another without leaving could go past the
  // cap. A trip already running is never blocked from saving. Fails open on
  // a count error.
  const handleStart = useCallback(async () => {
    if (!isPremium && user) {
      const count = await countFreeUses(user.id).catch(() => null);
      if (count !== null && count >= FREE_USE_LIMIT) {
        trackFunnel("limit_reached", { feature: "mileage", limit: FREE_USE_LIMIT, count });
        setTripLimitReached(true);
        return;
      }
    }
    setShowPurpose(true);
  }, [isPremium, user]);

  const confirmStart = useCallback(async () => {
    setShowPurpose(false);
    setStartTime(new Date());
    setDistanceKm(0);
    setCoords(currentPos ? [currentPos] : []);
    setStartPos(currentPos);
    setStartAddress(null);
    lastCoordRef.current = currentPos;
    pausedKmRef.current = 0;
    setStatus("running");
    // Resolve the SARS "From" place in the background — never blocks the start.
    addressForCoords(currentPos?.latitude, currentPos?.longitude).then((a) => {
      if (a) setStartAddress(a);
    });
    await startTracking();
  }, [currentPos, startTracking]);

  const startBlocked = !selectedVehicleId || !!validateTripReason(tripNote);

  const handlePause = useCallback(() => {
    stopTracking();
    pausedKmRef.current = distanceKm;
    setStatus("paused");
  }, [stopTracking, distanceKm]);

  const handleResume = useCallback(async () => {
    setStatus("running");
    await startTracking();
  }, [startTracking]);

  // ── Save trip to Supabase ─────────────────────────────────────────────────
  const saveTrip = useCallback(async () => {
    if (!user) return;
    setSaving(true);
    try {
      const tripDate = localISODate(startTime ?? new Date());
      // Either can come back null (no signal / geocoder unavailable) — the
      // trip still saves and shows in the logbook as needing From/To.
      const [fromAddress, toAddress] = await Promise.all([
        startAddress ?? addressForCoords(startPos?.latitude, startPos?.longitude),
        addressForCoords(currentPos?.latitude, currentPos?.longitude),
      ]);

      const data = await mileageService.createTrip(user.id, {
        purpose: selectedPurpose.label,
        distance_km: parseFloat(distanceKm.toFixed(3)),
        duration_seconds: elapsed,
        start_lat: startPos?.latitude ?? null,
        start_lng: startPos?.longitude ?? null,
        end_lat: currentPos?.latitude ?? null,
        end_lng: currentPos?.longitude ?? null,
        tax_year: taxYearForDate(tripDate),
        notes: tripNote.trim() || null,
        trip_date: tripDate,
        vehicle_id: selectedVehicleId,
        start_address: fromAddress,
        end_address: toAddress,
        odometer_start: null,
        odometer_end: null,
        source: "gps",
      });
      trackFirstAction("mileage_trip");
      // New business km change the vehicle's wear & tear claim. Not awaited:
      // the summary screen shouldn't wait on it.
      useVehicleStore.getState().syncWearAndTear(user.id, data.tax_year);

      clearSavedTrip();

      // Navigate to summary with saved trip ID
      router.push({
        pathname: "/mileage-trip-summary",
        params: {
          tripId: data.id,
          distanceKm: distanceKm.toFixed(2),
          elapsed: String(elapsed),
          purpose: selectedPurpose.label,
          itr12: selectedPurpose.itr12,
          note: tripNote,
          startTime: startTime?.toISOString() ?? "",
          startLat: String(startPos?.latitude ?? 0),
          startLon: String(startPos?.longitude ?? 0),
          endLat: String(currentPos?.latitude ?? 0),
          endLon: String(currentPos?.longitude ?? 0),
        },
      });
    } catch {
      showNotice({
        title: "Couldn't save your trip",
        message: "Please check your internet connection and try again. Your trip is still here, so nothing is lost.",
      });
    } finally {
      setSaving(false);
    }
  }, [
    user,
    selectedPurpose,
    distanceKm,
    elapsed,
    startPos,
    currentPos,
    tripNote,
    startTime,
    router,
    selectedVehicleId,
    startAddress,
  ]);

  const handleEnd = useCallback(() => {
    setShowEndConfirm(true);
  }, [setShowEndConfirm]);

  const confirmEnd = useCallback(async () => {
    setShowEndConfirm(false);
    stopTracking();
    setStatus("idle");
    await saveTrip();
  }, [setShowEndConfirm, stopTracking, saveTrip]);

  // Discard the trip entirely — no row is ever written to mileage_trips.
  // Distinct from handleEnd, which always saves. Lets the user bail out of a
  // trip started by accident (or a test drive) without it landing in their
  // logbook, so there's nothing to clean up afterwards from Trip History.
  const handleCancel = useCallback(() => {
    setShowDiscardConfirm(true);
  }, [setShowDiscardConfirm]);

  const confirmDiscard = useCallback(() => {
    setShowDiscardConfirm(false);
    stopTracking();
    clearSavedTrip();
    setStatus("idle");
    setDistanceKm(0);
    setCoords([]);
    setStartTime(null);
    setElapsed(0);
    setStartPos(null);
    setTripNote("");
    setStartAddress(null);
    lastCoordRef.current = null;
    pausedKmRef.current = 0;
  }, [setShowDiscardConfirm, stopTracking, clearSavedTrip]);

  const elapsedStr = formatElapsed(elapsed);

  // ── Split distance into whole and decimal parts ───────────────────────────
  const [wholeKm, decimalKm] = distanceKm.toFixed(2).split(".");

  if (!mayTrackTrips && travelLoaded && status === "idle") {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Work trips" showBack />
        <View style={{ flex: 1, justifyContent: "center", padding: 32 }}>
          <Text style={{ ...typography.bodyM, fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12 }}>
            {travelAnswered ? "Your trips don't count this year" : "Trips only count for some employees"}
          </Text>
          <Text style={{ ...typography.bodyS, color: colour.textSub, marginBottom: 28, lineHeight: 21 }}>
            {travelAnswered
              ? "Your travel check says you can't claim for your car this tax year, so there's no need to log trips. If your pay or travel allowance changes, do the check again."
              : "You can only claim for your car if your employer pays you a travel allowance, most of your pay is commission, or you have a company car. Answer three quick questions to find out."}
          </Text>
          <TouchableOpacity
            onPress={() => router.replace((travelAnswered ? "/deductions" : "/travel-check") as any)}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, alignItems: "center" }}
          >
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>
              {travelAnswered ? "See what you can claim" : "Check if I can claim travel"}
            </Text>
          </TouchableOpacity>
          {travelAnswered && (
            <TouchableOpacity onPress={() => router.replace("/travel-check" as any)} style={{ marginTop: space.lg, alignItems: "center" }}>
              <Text style={{ ...typography.bodyS, color: colour.primary, fontWeight: "700" }}>Do the check again</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (!mileageGateReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colour.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colour.primary} size="large" />
      </View>
    );
  }

  if (tripLimitReached) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Mileage Tracker" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Text style={{ ...typography.bodyM, fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12, textAlign: "center" }}>
            {FREE_USES_DONE_TITLE}
          </Text>
          <Text style={{ ...typography.bodyS, color: colour.textSub, textAlign: "center", marginBottom: 32 }}>
            {FREE_USES_DONE_MESSAGE}
          </Text>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "mileage", action: "upgrade" });
              router.replace("/paywall-upgrade?from=mileage_limit" as any);
            }}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 32 }}
          >
            <Text style={{ ...typography.btnL, color: colour.textOnPrimary }}>Upgrade to Pro</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "mileage", action: "not_now" });
              safeBack(router);
            }}
            style={{ marginTop: space.lg }}
          >
            <Text style={{ ...typography.bodyS, color: colour.textSub }}>Go back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <SafeAreaView edges={["top"]} style={{ backgroundColor: colour.background }}>
        <MXHeader
          title="Mileage tracker"
          showBack
          right={
            <TouchableOpacity
              onPress={() => router.push("/mileage-history")}
              style={{
                backgroundColor: colour.white,
                borderWidth: 1,
                borderColor: colour.border,
                borderRadius: radius.pill,
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
              }}
            >
              <Text style={{ ...typography.actionS, color: colour.text }}>
                History
              </Text>
            </TouchableOpacity>
          }
        />
      </SafeAreaView>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: space["3xl"] }}
        showsVerticalScrollIndicator={false}
      >
        {/* Map - larger at 280px */}
        <View
          style={{
            marginTop: -space.lg,
            marginHorizontal: space.md,
            borderRadius: radius.lg,
            overflow: "hidden",
            height: 280,
            ...platformShadow,
          }}
        >
          <MapView
            ref={mapRef}
            provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
            style={{ flex: 1 }}
            userInterfaceStyle="light"
            // The rounded-corner overflow:hidden wrapper above forces Android to
            // composite this SurfaceView into an offscreen layer; without these
            // two flags that renders solid black instead of the map tiles.
            needsOffscreenAlphaCompositing={Platform.OS === "android"}
            renderToHardwareTextureAndroid={Platform.OS === "android"}
            initialRegion={
              currentPos
                ? { ...currentPos, latitudeDelta: 0.01, longitudeDelta: 0.01 }
                : DEFAULT_REGION
            }
            showsUserLocation
            showsMyLocationButton={false}
            showsCompass={false}
          >
            {startPos && (
              <Marker
                coordinate={startPos}
                title="Start"
                pinColor={colour.brandTeal}
              />
            )}
            {coords.length > 1 && (
              <Polyline
                coordinates={coords}
                strokeColor={colour.primary}
                strokeWidth={4}
              />
            )}
          </MapView>
          {!locationReady && (
            <View
              style={{
                position: "absolute",
                bottom: space.sm,
                alignSelf: "center",
                backgroundColor: "rgba(0,0,0,0.55)",
                borderRadius: radius.pill,
                paddingHorizontal: space.md,
                paddingVertical: 6,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ActivityIndicator color="#fff" size="small" />
              <Text style={{ ...typography.captionM, color: "#fff" }}>
                Acquiring GPS…
              </Text>
            </View>
          )}
          {status !== "idle" && (
            <View
              style={{
                position: "absolute",
                top: space.sm,
                left: space.sm,
                backgroundColor:
                  status === "running" ? colour.brandTeal : colour.warning,
                borderRadius: radius.pill,
                paddingHorizontal: space.sm,
                paddingVertical: 4,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
              }}
            >
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: colour.text,
                }}
              />
              <Text style={{ ...typography.captionM, color: colour.text }}>
                {status === "running" ? "TRACKING" : "PAUSED"}
              </Text>
            </View>
          )}
        </View>

        {/* ── Distance card (redesigned) ─────────────────────────────────── */}
        <View
          style={{
            marginHorizontal: space.md,
            marginTop: space.md,
            backgroundColor: colour.white,
            borderRadius: radius.lg,
            padding: space.xl,
            ...platformShadow,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            {/* Left: big number */}
            <View style={{ flexDirection: "row", alignItems: "baseline" }}>
              <Text
                style={{
                  fontSize: 44,
                  fontFamily: "Inter_800ExtraBold",
                  color: colour.text,
                  letterSpacing: -2,
                  lineHeight: 48,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {wholeKm}
              </Text>
              <Text
                style={{
                  fontSize: 36,
                  fontFamily: "Inter_300Light",
                  color: colour.borderLight,
                  lineHeight: 48,
                }}
              >
                .
              </Text>
              <Text
                style={{
                  fontSize: 28,
                  fontFamily: "Inter_700Bold",
                  color: colour.primary,
                  letterSpacing: -1,
                  lineHeight: 48,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {decimalKm}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  fontFamily: "Inter_600SemiBold",
                  color: colour.textHint,
                  letterSpacing: 0.3,
                  marginLeft: 6,
                  marginBottom: 4,
                }}
              >
                km
              </Text>
            </View>

            {/* Right: noir stat pills */}
            <View style={{ alignItems: "flex-end", gap: 6 }}>
              <View
                style={{
                  backgroundColor: colour.noir,
                  borderRadius: radius.sm,
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontFamily: "Inter_700Bold",
                    color: colour.onNoir,
                  }}
                >
                  {elapsedStr}
                </Text>
                <Text
                  style={{
                    fontSize: 9,
                    fontFamily: "Inter_600SemiBold",
                    color: colour.onNoir2,
                  }}
                >
                  DURATION
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colour.primary,
                  borderRadius: radius.sm,
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontFamily: "Inter_700Bold",
                    color: colour.onPrimary,
                  }}
                >
                  {selectedVehicle?.registration ?? "—"}
                </Text>
                <Text
                  style={{
                    fontSize: 9,
                    fontFamily: "Inter_600SemiBold",
                    color: colour.primary100,
                  }}
                >
                  VEHICLE
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Trip info card */}
        {status !== "idle" && (
          <View
            style={{
              marginHorizontal: space.md,
              marginTop: space.md,
              backgroundColor: colour.white,
              borderRadius: radius.lg,
              padding: space.md,
              ...platformShadow,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.sm,
              }}
            >
              <View
                style={{
                  backgroundColor: "transparent",
                  borderRadius: radius.md,
                  padding: space.sm,
                }}
              >
                <IconSymbol name="car.fill" size={18} color={colour.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ ...typography.bodyM, color: colour.text }}>
                  {selectedPurpose.label}
                </Text>
                <Text style={{ ...typography.bodyXS, color: colour.textSub }}>
                  {selectedVehicle ? `${vehicleLabel(selectedVehicle)} · ` : ""}Started{" "}
                  {startTime ? formatTime(startTime) : "—"}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colour.white,
                  borderWidth: 1,
                  borderColor: colour.border,
                  borderRadius: radius.sm,
                  paddingHorizontal: space.sm,
                  paddingVertical: 4,
                }}
              >
                <Text style={{ ...typography.captionM, color: colour.primary }}>
                  {selectedPurpose.itr12}
                </Text>
              </View>
            </View>
            {tripNote ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: space.sm }}>
                <IconSymbol name="pencil" size={11} color={colour.textSub} />
                <Text style={{ ...typography.bodyXS, color: colour.textSub, flex: 1 }}>
                  {tripNote}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {/* Controls */}
        <View style={{ marginHorizontal: space.md, marginTop: space.lg }}>
          {status === "idle" && (
            <>
              <TouchableOpacity
                onPress={handleStart}
                style={{
                  backgroundColor: colour.primary,
                  borderRadius: radius.pill,
                  paddingVertical: space.md,
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: space.sm,
                }}
                activeOpacity={0.85}
              >
                <IconSymbol name="play.fill" size={20} color={colour.onPrimary} />
                <Text style={{ ...typography.actionL, color: colour.onPrimary }}>
                  Start trip
                </Text>
              </TouchableOpacity>

              <InfoBanner
                title="Work trips only"
                body="Only log trips for work. Driving between home and your usual workplace doesn't count, so don't log it."
                style={{ marginTop: space.md }}
              />
            </>
          )}

          {status === "running" && (
            <View style={{ gap: space.sm }}>
              <TouchableOpacity
                onPress={handlePause}
                style={{
                  backgroundColor: colour.warning,
                  borderRadius: radius.pill,
                  paddingVertical: space.md,
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: space.sm,
                }}
                activeOpacity={0.85}
              >
                <IconSymbol name="pause.fill" size={18} color={colour.onPrimary} />
                <Text style={{ ...typography.actionL, color: colour.onPrimary }}>
                  Pause trip
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleEnd}
                disabled={saving}
                style={{
                  backgroundColor: colour.white,
                  borderRadius: radius.pill,
                  paddingVertical: space.md,
                  alignItems: "center",
                  borderWidth: 2,
                  borderColor: colour.danger,
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: space.sm,
                }}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color={colour.danger} />
                ) : (
                  <>
                    <IconSymbol name="stop.fill" size={18} color={colour.danger} />
                    <Text style={{ ...typography.actionL, color: colour.danger }}>
                      End & save trip
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleCancel}
                disabled={saving}
                style={{ alignItems: "center", paddingVertical: space.sm }}
                activeOpacity={0.6}
              >
                <Text style={{ ...typography.actionS, color: colour.textSub }}>
                  Discard trip (don't save)
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {status === "paused" && (
            <View style={{ gap: space.sm }}>
              <TouchableOpacity
                onPress={handleResume}
                style={{
                  backgroundColor: colour.primary,
                  borderRadius: radius.pill,
                  paddingVertical: space.md,
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: space.sm,
                }}
                activeOpacity={0.85}
              >
                <IconSymbol name="play.fill" size={18} color={colour.onPrimary} />
                <Text style={{ ...typography.actionL, color: colour.onPrimary }}>
                  Resume trip
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleEnd}
                disabled={saving}
                style={{
                  backgroundColor: colour.white,
                  borderRadius: radius.pill,
                  paddingVertical: space.md,
                  alignItems: "center",
                  borderWidth: 2,
                  borderColor: colour.danger,
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: space.sm,
                }}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color={colour.danger} />
                ) : (
                  <>
                    <IconSymbol name="stop.fill" size={18} color={colour.danger} />
                    <Text style={{ ...typography.actionL, color: colour.danger }}>
                      End & save trip
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleCancel}
                disabled={saving}
                style={{ alignItems: "center", paddingVertical: space.sm }}
                activeOpacity={0.6}
              >
                <Text style={{ ...typography.actionS, color: colour.textSub }}>
                  Discard trip (don't save)
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Purpose modal */}
      <Modal
        visible={showPurpose}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPurpose(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
        <View
          style={{
            flex: 1,
            justifyContent: "flex-end",
            backgroundColor: "rgba(0,0,0,0.45)",
          }}
        >
          {/* Tapping the dimmed area above the sheet closes it. */}
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setShowPurpose(false)}
            accessibilityLabel="Close"
          />
          <View
            style={{
              backgroundColor: colour.white,
              borderTopLeftRadius: radius.xl,
              borderTopRightRadius: radius.xl,
              paddingHorizontal: space.md,
              // Clear of the Android buttons, or Cancel sits under them.
              paddingBottom: space.lg + insets.bottom,
              paddingTop: space.md,
              maxHeight: "90%",
            }}
          >
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {NEW_TRIP_SHEET ? (
              <NewTripSheet
                vehicles={tripVehicles}
                selectedVehicleId={selectedVehicleId}
                onSelectVehicle={setSelectedVehicleId}
                onAddVehicle={() => {
                  // Close the sheet first: a native Modal would stay on top of
                  // the pushed screen otherwise.
                  setShowPurpose(false);
                  router.push("/vehicle-form");
                }}
                purposeKey={selectedPurpose.key}
                onPurpose={setSelectedPurpose}
                note={tripNote}
                onNote={setTripNote}
                claimLine={claimLine}
                startBlocked={startBlocked}
                blockedReason={!selectedVehicleId ? "Add your vehicle to start." : "Say why you're going to start."}
                onStart={confirmStart}
                onCancel={() => setShowPurpose(false)}
              />
            ) : (<>
            <View
              style={{
                width: 40,
                height: 4,
                backgroundColor: colour.borderLight,
                borderRadius: radius.pill,
                alignSelf: "center",
                marginBottom: space.md,
              }}
            />
            <Text
              style={{
                ...typography.h4,
                color: colour.text,
                marginBottom: space.xs,
              }}
            >
              New trip
            </Text>
            <Text
              style={{
                ...typography.bodyS,
                color: colour.textSub,
                marginBottom: space.md,
              }}
            >
              SARS needs to know which vehicle you used and why you went.
            </Text>

            <SectionEyebrow style={{ marginBottom: space.xs }}>Vehicle</SectionEyebrow>
            <VehiclePicker
              vehicles={tripVehicles}
              selectedId={selectedVehicleId}
              onSelect={setSelectedVehicleId}
              onAddVehicle={() => {
                // Close the sheet first — a native Modal would stay on top of
                // the pushed screen otherwise.
                setShowPurpose(false);
                router.push("/vehicle-form");
              }}
            />

            <SectionEyebrow style={{ marginTop: space.md, marginBottom: space.xs }}>Type of trip</SectionEyebrow>

            {TRIP_PURPOSES.map((p) => (
              <TouchableOpacity
                key={p.key}
                onPress={() => setSelectedPurpose(p)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: space.sm,
                  paddingHorizontal: space.sm,
                  borderRadius: radius.md,
                  backgroundColor: "transparent",
                  marginBottom: 4,
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    borderWidth: 2,
                    borderColor:
                      selectedPurpose.key === p.key
                        ? colour.primary
                        : colour.border,
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: space.sm,
                  }}
                >
                  {selectedPurpose.key === p.key && (
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: colour.primary,
                      }}
                    />
                  )}
                </View>
                <Text
                  style={{ ...typography.bodyM, color: colour.text, flex: 1 }}
                >
                  {p.label}
                </Text>
                <Text style={{ ...typography.bodyXS, color: colour.textSub }}>
                  {p.itr12}
                </Text>
              </TouchableOpacity>
            ))}

            <View style={{ marginTop: space.md }}>
              <Text
                style={{
                  ...typography.bodyXS,
                  color: colour.textSub,
                  marginBottom: 4,
                }}
              >
                Why are you going? (SARS needs this)
              </Text>
              <TextInput
                value={tripNote}
                onChangeText={setTripNote}
                placeholder="e.g. Meeting with ABC Ltd re: website quote"
                placeholderTextColor={colour.textHint}
                style={{
                  borderBottomWidth: 1,
                  borderBottomColor: colour.border,
                  paddingVertical: space.xs,
                  ...typography.bodyM,
                  color: colour.text,
                }}
              />
            </View>

            <TouchableOpacity
              onPress={confirmStart}
              disabled={startBlocked}
              style={{
                backgroundColor: colour.primary,
                borderRadius: radius.pill,
                paddingVertical: space.md,
                alignItems: "center",
                marginTop: space.lg,
                flexDirection: "row",
                justifyContent: "center",
                gap: space.sm,
                opacity: startBlocked ? 0.45 : 1,
              }}
              activeOpacity={0.85}
            >
              <IconSymbol name="play.fill" size={18} color={colour.onPrimary} />
              <Text style={{ ...typography.actionL, color: colour.onPrimary }}>
                Start tracking
              </Text>
            </TouchableOpacity>
            {startBlocked && (
              <Text
                style={{
                  ...typography.bodyXS,
                  color: colour.textSub,
                  textAlign: "center",
                  marginTop: space.sm,
                }}
              >
                {!selectedVehicleId ? "Add your vehicle to start." : "Say why you're going to start."}
              </Text>
            )}
            <TouchableOpacity
              onPress={() => setShowPurpose(false)}
              style={{ alignItems: "center", paddingVertical: space.sm, marginTop: space.sm }}
            >
              <Text style={{ color: colour.textSub, fontSize: 13 }}>Cancel</Text>
            </TouchableOpacity>
            </>)}
            </ScrollView>
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      <MXTabBar />

      {notice}
      <AnnouncementModal
        visible={showAddVehicle && status === "idle"}
        icon="car.fill"
        eyebrow="Mileage logbook"
        title="Add your vehicle"
        subtitle="Your logbook needs your vehicle's make, model, year and number plate, plus its km readings. It takes about a minute."
        primaryLabel="Add vehicle"
        onPrimary={() => {
          setShowAddVehicle(false);
          router.push("/vehicle-form");
        }}
        secondaryLabel="Not now"
        onSecondary={() => setShowAddVehicle(false)}
        onClose={() => setShowAddVehicle(false)}
      />

      <ConfirmModal
        visible={showEndConfirm}
        title="End trip?"
        message={`You've travelled ${distanceKm.toFixed(2)} km. End and save this trip?`}
        confirmLabel="End & Save"
        cancelLabel="Cancel"
        destructive={false}
        icon="checkmark.circle.fill"
        onConfirm={confirmEnd}
        onCancel={() => setShowEndConfirm(false)}
      />
      <ConfirmModal
        visible={showDiscardConfirm}
        title="Discard trip?"
        message={`You've travelled ${distanceKm.toFixed(2)} km. This trip will NOT be saved.`}
        confirmLabel="Discard"
        cancelLabel="Keep tracking"
        destructive
        icon="trash.fill"
        onConfirm={confirmDiscard}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </View>
  );
}
