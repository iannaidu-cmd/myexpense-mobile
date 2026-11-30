import { trackFunnel } from "@/services/funnelService";
import { showNotice } from "@/components/NoticeHost";
import { AnnouncementModal } from "@/components/AnnouncementModal";
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE, FREE_USES_NOTICE_KEY, FREE_USES_SUMMARY } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import { receiptState } from "@/lib/receiptState";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space, typography } from "@/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
    SafeAreaView,
    useSafeAreaInsets,
} from "react-native-safe-area-context";
import { safeBack } from "@/lib/navigation";

type PickOutcome = { kind: "denied" } | { kind: "cancelled" } | { kind: "picked"; uri: string };

// Asks for photo access and opens the library. Plain async (no React state)
// so the screen can apply the result once it arrives.
async function pickReceiptImage(): Promise<PickOutcome> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== "granted") return { kind: "denied" };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 0.9,
  });
  if (result.canceled) return { kind: "cancelled" };
  return { kind: "picked", uri: result.assets[0].uri };
}

export default function UploadFromGalleryScreen() {
  const router = useRouter();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();
  const insets = useSafeAreaInsets();
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [premiumChecked, setPremiumChecked] = useState(false);
  const [scanBlocked, setScanBlocked] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);
  const [showAllowanceNotice, setShowAllowanceNotice] = useState(false);

  // Refresh premium status before deciding whether the free-tier scan cap applies.
  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);

  // Enforce the shared free-use cap - a gallery upload spends a use exactly
  // like a camera capture does.
  // Fails open on a count-check error — a network blip shouldn't block a scan.
  useEffect(() => {
    if (!premiumChecked || !user || isPremium) return;
    countFreeUses(user.id)
      .then((count) => {
        if (count >= FREE_USE_LIMIT) {
          trackFunnel("limit_reached", { feature: "scan", limit: FREE_USE_LIMIT, count });
          setScanBlocked(true);
        }
      })
      .catch(() => {})
      .finally(() => setFreeCountChecked(true));
  }, [premiumChecked, isPremium, user]);
  // Premium users are ready as soon as we know they're premium; free users
  // once their use count is in. Sticky once open (set during render, not in
  // an effect), so a premium status change mid-session can't pull the screen
  // back to the spinner or, on mileage, stop a trip in progress.
  const [scanGateReady, setScanGateReady] = useState(false);
  if (!scanGateReady && premiumChecked && !!user && (isPremium || freeCountChecked)) {
    setScanGateReady(true);
  }

  // One-off heads-up about free uses - shared AsyncStorage key with
  // scan-receipt-camera.tsx, so it only ever shows once.
  useEffect(() => {
    if (!scanGateReady || isPremium || scanBlocked) return;
    AsyncStorage.getItem(FREE_USES_NOTICE_KEY).then((seen) => {
      if (!seen) setShowAllowanceNotice(true);
    });
  }, [scanGateReady, isPremium, scanBlocked]);

  const dismissAllowanceNotice = () => {
    setShowAllowanceNotice(false);
    AsyncStorage.setItem(FREE_USES_NOTICE_KEY, "1").catch(() => {});
  };

  const handlePick = useCallback((outcome: PickOutcome) => {
    if (outcome.kind === "denied") {
      showNotice({
        title: "Allow access to your photos",
        message: "To upload a receipt, let MyExpense use your photos. You can switch this on in your phone's settings.",
        icon: "photo.fill",
        onConfirm: () => safeBack(router),
      });
    } else if (outcome.kind === "cancelled") {
      safeBack(router);
    } else {
      setPickedUri(outcome.uri);
    }
  }, [router]);

  const openPicker = useCallback(() => {
    pickReceiptImage().then(handlePick);
  }, [handlePick]);

  // Open the picker straight away once the free-use check has passed.
  useEffect(() => {
    if (!scanGateReady || scanBlocked) return;
    let active = true;
    pickReceiptImage().then((outcome) => { if (active) handlePick(outcome); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanGateReady, scanBlocked]);

  const handleUpload = async () => {
    if (!pickedUri || !user) return;
    // Re-count at upload time: the mount check runs once, and a scan from the
    // camera may have used up the allowance since. Fails open on a count error.
    if (!isPremium) {
      const count = await countFreeUses(user.id).catch(() => null);
      if (count !== null && count >= FREE_USE_LIMIT) {
        trackFunnel("limit_reached", { feature: "scan", limit: FREE_USE_LIMIT, count });
        setScanBlocked(true);
        return;
      }
    }
    setUploading(true);
    try {
      const fileName = `receipt_${Date.now()}.jpg`;
      const storagePath = `${user.id}/receipts/${fileName}`;

      const manipulated = await ImageManipulator.manipulateAsync(
        pickedUri,
        [{ resize: { width: 800 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG },
      );

      const uploadResponse = await fetch(manipulated.uri);
      const arrayBuffer = await uploadResponse.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      const { supabase } = await import("@/lib/supabase");

      const UPLOAD_TIMEOUT_MS = 60_000;
      let uploadTimer: ReturnType<typeof setTimeout> | undefined;
      const uploadTimeout = new Promise<never>((_, reject) => {
        uploadTimer = setTimeout(
          () => reject(new Error("Upload timed out. Please check your connection and try again.")),
          UPLOAD_TIMEOUT_MS,
        );
      });

      // Cleared either way so the timer can't reject later with nobody listening.
      const { error: uploadError } = await Promise.race([
        supabase.storage.from("receipts").upload(storagePath, uint8Array, {
          upsert: true,
          contentType: "image/jpeg",
        }),
        uploadTimeout,
      ]).finally(() => clearTimeout(uploadTimer));
      if (uploadError) throw new Error(uploadError.message);

      await supabase.from("receipts").insert({
        user_id: user.id,
        storage_path: storagePath,
        file_name: fileName,
        ocr_status: "pending",
      });

      // Convert to base64 for receiptState
      const b64Response = await fetch(manipulated.uri);
      const b64Blob = await b64Response.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          resolve(dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl);
        };
        reader.onerror = () => reject(new Error("FileReader failed"));
        reader.readAsDataURL(b64Blob);
      });

      // Pass local URI for preview — bucket is private so no public URL is generated
      receiptState.set(base64, manipulated.uri, storagePath);
      router.push("/scan-receipt-processing" as any);
    } catch {
      showNotice({ title: "Couldn't upload your receipt", message: "Please check your internet connection and try again." });
    } finally {
      setUploading(false);
    }
  };

  if (!scanGateReady) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colour.background, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colour.primary} size="large" />
      </SafeAreaView>
    );
  }

  if (scanBlocked) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colour.background }}>
        <StatusBar barStyle="dark-content" />
        <MXHeader title="Upload receipt" showBack />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Text style={[typography.bodyM, { fontWeight: "800", fontSize: 20, color: colour.text, marginBottom: 12, textAlign: "center" }]}>
            {FREE_USES_DONE_TITLE}
          </Text>
          <Text style={[typography.bodyS, { color: colour.textSub, textAlign: "center", marginBottom: 32 }]}>
            {FREE_USES_DONE_MESSAGE}
          </Text>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "scan", action: "upgrade" });
              router.replace("/paywall-upgrade?from=gallery_limit" as any);
            }}
            style={{ backgroundColor: colour.primary, borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 32 }}
          >
            <Text style={[typography.btnL, { color: colour.textOnPrimary }]}>Upgrade to Pro</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              trackFunnel("limit_action", { feature: "scan", action: "not_now" });
              safeBack(router);
            }}
            style={{ marginTop: 16 }}
          >
            <Text style={[typography.bodyS, { color: colour.textSub }]}>Not now</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Show a loading state while the picker is opening
  if (!pickedUri) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: colour.primary,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator color={colour.textOnPrimary} size="large" />
        <Text
          style={[
            typography.bodyM,
            { color: "rgba(255,255,255,0.75)", marginTop: space.md },
          ]}
        >
          Opening gallery…
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />

      <MXHeader title="Upload receipt" showBack />

      {/* Card */}
      <View
        style={{
          flex: 1,
          backgroundColor: colour.bgCard,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
          marginTop: -2,
          padding: space.lg,
        }}
      >
        {/* Preview */}
        <Image
          source={{ uri: pickedUri }}
          style={{
            width: "100%",
            flex: 1,
            borderRadius: radius.md,
            marginBottom: space.lg,
          }}
          resizeMode="contain"
        />

        {/* Tips */}
        <View
          style={{
            backgroundColor: colour.white,
            borderWidth: 1,
            borderColor: colour.border,
            borderRadius: radius.md,
            padding: space.md,
            marginBottom: space.lg,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.xs,
              marginBottom: space.xs,
            }}
          >
            <IconSymbol name="list.bullet.clipboard.fill" size={14} color={colour.primary} />
            <Text style={[typography.labelS, { color: colour.primary }]}>
              Tips for best results
            </Text>
          </View>
          <Text style={[typography.bodyS, { color: colour.primary }]}>
            • Ensure the receipt is fully visible and well-lit{"\n"}• Avoid
            blurry or dark images{"\n"}• JPEG and PNG formats are supported
          </Text>
        </View>

        {/* Choose different + Upload */}
        <TouchableOpacity
          onPress={openPicker}
          style={{
            borderRadius: radius.pill,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1.5,
            borderColor: colour.primary,
            marginBottom: space.sm,
          }}
        >
          <Text style={[typography.btnM, { color: colour.primary }]}>
            Choose Different Image
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleUpload}
          disabled={uploading}
          style={{
            backgroundColor: colour.primary,
            borderRadius: radius.pill,
            height: 52,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: space.md,
          }}
        >
          {uploading ? (
            <ActivityIndicator color={colour.textOnPrimary} />
          ) : (
            <Text style={[typography.btnL, { color: colour.textOnPrimary }]}>
              Upload receipt
            </Text>
          )}
        </TouchableOpacity>
      </View>
      <MXTabBar />

      <AnnouncementModal
        visible={showAllowanceNotice}
        icon="camera.fill"
        iconColour={colour.primary}
        eyebrow="Free plan"
        title={`You have ${FREE_USE_LIMIT} free uses`}
        subtitle={`${FREE_USES_SUMMARY} Upgrade to Pro anytime for no limits.`}
        primaryLabel="Got it"
        onPrimary={dismissAllowanceNotice}
        onClose={dismissAllowanceNotice}
      />
    </SafeAreaView>
  );
}
