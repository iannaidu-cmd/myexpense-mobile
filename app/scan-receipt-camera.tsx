import { trackFunnel } from "@/services/funnelService";
import { showNotice } from "@/components/NoticeHost";
import { AnnouncementModal } from "@/components/AnnouncementModal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { FREE_USE_LIMIT, FREE_USES_DONE_MESSAGE, FREE_USES_DONE_TITLE, FREE_USES_NOTICE_KEY, FREE_USES_SUMMARY } from "@/constants/freeTier";
import { countFreeUses } from "@/services/freeUsageService";
import { supabase } from "@/lib/supabase";
import { receiptState } from "@/lib/receiptState";
import { expenseService } from "@/services/expenseService";
import { cancelReceiptReminder } from "@/services/notificationService";
import { useAuthStore } from "@/stores/authStore";
import { colour } from "@/tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CameraType, CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useIsFocused } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { safeBack } from "@/lib/navigation";

const C = colour;

function CornerBrackets({
  color = C.brandTeal,
  size = 28,
  thickness = 3,
}: {
  color?: string;
  size?: number;
  thickness?: number;
}) {
  const s = (top: boolean, left: boolean) => ({
    position: "absolute" as const,
    top: top ? 0 : undefined,
    bottom: !top ? 0 : undefined,
    left: left ? 0 : undefined,
    right: !left ? 0 : undefined,
    width: size,
    height: size,
    borderColor: color,
    borderTopWidth: top ? thickness : 0,
    borderBottomWidth: !top ? thickness : 0,
    borderLeftWidth: left ? thickness : 0,
    borderRightWidth: !left ? thickness : 0,
    borderTopLeftRadius: top && left ? 6 : 0,
    borderTopRightRadius: top && !left ? 6 : 0,
    borderBottomLeftRadius: !top && left ? 6 : 0,
    borderBottomRightRadius: !top && !left ? 6 : 0,
  });
  return (
    <>
      <View style={s(true, true)} />
      <View style={s(true, false)} />
      <View style={s(false, true)} />
      <View style={s(false, false)} />
    </>
  );
}

// Resize image to max 800px wide at 60% quality before converting to base64
// This brings base64 from ~2MB down to ~150KB which the Edge Function can handle
const toBase64 = async (uri: string): Promise<string> => {
  const manipulated = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: 800 } }],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
  );
  const response = await fetch(manipulated.uri);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
};

export default function ScanReceiptCameraScreen() {
  const router = useRouter();
  const { expenseId } = useLocalSearchParams<{ expenseId?: string }>();
  const { user, isPremium, isInitialised, refreshPremiumStatus } = useAuthStore();
  const isFocused = useIsFocused();
  const { width: screenWidth } = useWindowDimensions();
  // Android draws edge to edge: keep the controls above the navigation bar.
  const insets = useSafeAreaInsets();
  const frameWidth = screenWidth - 48;
  const frameHeight = frameWidth * 1.4;
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing] = useState<CameraType>("back");
  const [torchOn, setTorchOn] = useState(false);
  const [uploading, setUploading] = useState(false);
  // The camera unmounts whenever this screen loses focus, so it has to start
  // up again each time you come back. Tapping the shutter before it's ready
  // makes takePictureAsync fail, so capture waits for onCameraReady.
  const [cameraReady, setCameraReady] = useState(false);
  const [captureAnim] = useState(() => new Animated.Value(1));

  const [premiumChecked, setPremiumChecked] = useState(false);
  const [scanBlocked, setScanBlocked] = useState(false);
  const [freeCountChecked, setFreeCountChecked] = useState(false);
  const [showAllowanceNotice, setShowAllowanceNotice] = useState(false);
  const [showUploadFailedChoice, setShowUploadFailedChoice] = useState(false);

  // Refresh premium status before deciding whether the free-tier scan cap applies.
  useEffect(() => {
    if (!isInitialised || !user) return;
    refreshPremiumStatus().finally(() => setPremiumChecked(true));
  }, [isInitialised, user]);

  // Enforce the shared free-use cap once premium status is known.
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

  // One-off heads-up telling free users about their free uses, shown the
  // first time they reach Scan - not shown once they've already hit the cap,
  // since the blocked-screen copy covers that case.
  useEffect(() => {
    if (!scanGateReady || isPremium || scanBlocked) return;
    AsyncStorage.getItem(FREE_USES_NOTICE_KEY).then((seen) => {
      if (!seen) setShowAllowanceNotice(true);
    });
  }, [scanGateReady, isPremium, scanBlocked]);

  // The camera unmounts when the screen loses focus, so it must report ready
  // again. Adjusted during render rather than in an effect.
  if (!isFocused && cameraReady) setCameraReady(false);

  const dismissAllowanceNotice = () => {
    setShowAllowanceNotice(false);
    AsyncStorage.setItem(FREE_USES_NOTICE_KEY, "1").catch(() => {});
  };

  const animateCapture = () => {
    Animated.sequence([
      Animated.timing(captureAnim, {
        toValue: 0.93,
        duration: 80,
        useNativeDriver: true,
      }),
      Animated.timing(captureAnim, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const uploadAndProceed = async (uri: string, fileName: string) => {
    if (!user) return;
    setUploading(true);
    try {
      // Ensure the session is loaded and tokens are fresh before any Supabase call.
      // On iOS the session is restored from AsyncStorage asynchronously; calling
      // getSession() here guarantees the JWT is attached to subsequent requests.
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      const userId = session.user.id;
      const storagePath = `${userId}/receipts/${fileName}`;

      // Upload full-quality image to Supabase storage
      const response = await fetch(uri);
      const arrayBuffer = await response.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      const { error: uploadError } = await supabase.storage
        .from("receipts")
        .upload(storagePath, uint8Array, {
          upsert: true,
          contentType: "image/jpeg",
        });

      if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`);

      // Insert receipt record (non-fatal if it fails — upload succeeded)
      const { error: insertError } = await supabase.from("receipts").insert({
        user_id: userId,
        expense_id: expenseId ?? null,
        storage_path: storagePath,
        file_name: fileName,
        // Attaching to an existing expense skips OCR entirely (see below), so
        // there's no further processing to do — "done" rather than "pending".
        ocr_status: expenseId ? "done" : "pending",
      });
      if (insertError) {
        console.warn("Receipt record insert failed (non-fatal):", insertError.message);
      }

      // Attaching a receipt to an already-created expense (from the "add
      // receipt" action on expense-detail) — link the image directly and
      // skip OCR, since the expense's vendor/amount/date are already set
      // and shouldn't be silently overwritten by an OCR guess.
      if (expenseId) {
        await expenseService.updateExpense({ id: expenseId, storage_path: storagePath });
        await cancelReceiptReminder(expenseId).catch(() => {});
        router.replace({ pathname: "/expense-detail", params: { id: expenseId } } as any);
        return;
      }

      // Resize image and convert to base64 for OCR
      const base64 = await toBase64(uri);
      // Pass local URI for preview — bucket is private so no public URL is generated
      receiptState.set(base64, uri, storagePath);

      router.push("/scan-receipt-processing" as any);
    } catch (e: any) {
      console.error("Upload error:", e.message);
      if (expenseId) {
        showNotice({ title: "Couldn't upload your receipt", message: "Please check your internet connection and try again." });
      } else {
        setShowUploadFailedChoice(true);
      }
    } finally {
      setUploading(false);
    }
  };

  // The mount-time check above runs once, so a free user who stays on this
  // screen could otherwise scan past the cap. Re-count before every scan.
  // Fails open on a count error, like the mount check.
  const scanAllowed = async (): Promise<boolean> => {
    if (isPremium || !user) return true;
    const count = await countFreeUses(user.id).catch(() => null);
    if (count !== null && count >= FREE_USE_LIMIT) {
      trackFunnel("limit_reached", { feature: "scan", limit: FREE_USE_LIMIT, count });
      setScanBlocked(true);
      return false;
    }
    return true;
  };

  const handleCapture = async () => {
    if (!cameraRef.current || !cameraReady || uploading) return;
    if (!(await scanAllowed())) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    animateCapture();
    let photoUri: string | undefined;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      photoUri = photo?.uri;
    } catch (e) {
      console.error("Capture error:", e);
    }
    if (!photoUri) {
      showNotice({ title: "Couldn't take the photo", message: "Please try again, or pick the photo from your gallery." });
      return;
    }
    await uploadAndProceed(photoUri, `receipt_${Date.now()}.jpg`);
  };

  const handleGallery = async () => {
    if (!(await scanAllowed())) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAndProceed(result.assets[0].uri, `receipt_${Date.now()}.jpg`);
    }
  };

  if (!scanGateReady) {
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={C.brandTeal} size="large" />
      </View>
    );
  }

  if (scanBlocked) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#000",
          alignItems: "center",
          justifyContent: "center",
          padding: 32,
        }}
      >
        <Text
          style={{
            color: "#fff",
            fontSize: 20,
            fontWeight: "800",
            marginBottom: 12,
            textAlign: "center",
          }}
        >
          {FREE_USES_DONE_TITLE}
        </Text>
        <Text
          style={{
            color: "rgba(255,255,255,0.6)",
            fontSize: 14,
            textAlign: "center",
            marginBottom: 32,
          }}
        >
          {FREE_USES_DONE_MESSAGE}
        </Text>
        <TouchableOpacity
          onPress={() => {
            trackFunnel("limit_action", { feature: "scan", action: "upgrade" });
            router.replace("/paywall-upgrade?from=scan_limit" as any);
          }}
          style={{
            backgroundColor: C.primary,
            borderRadius: 14,
            paddingVertical: 14,
            paddingHorizontal: 32,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>
            Upgrade to Pro
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            trackFunnel("limit_action", { feature: "scan", action: "not_now" });
            safeBack(router);
          }}
          style={{ marginTop: 16 }}
        >
          <Text style={{ color: "rgba(255,255,255,0.5)", fontSize: 14 }}>
            Not now
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!permission) return <View style={{ flex: 1, backgroundColor: "#000" }} />;

  if (!permission.granted) {
    // Permanently denied (iOS won't re-show its own dialog at this point) —
    // the only way forward is Settings, so this state gets its own copy and
    // an explicit way back out.
    if (!permission.canAskAgain) {
      return (
        <View
          style={{
            flex: 1,
            backgroundColor: "#000",
            alignItems: "center",
            justifyContent: "center",
            padding: 32,
          }}
        >
          <Text
            style={{
              color: "#fff",
              fontSize: 20,
              fontWeight: "800",
              marginBottom: 12,
              textAlign: "center",
            }}
          >
            Camera Access Disabled
          </Text>
          <Text
            style={{
              color: "rgba(255,255,255,0.6)",
              fontSize: 14,
              textAlign: "center",
              marginBottom: 32,
            }}
          >
            Enable camera access in Settings to scan receipts for ITR12 compliance.
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            style={{
              backgroundColor: C.primary,
              borderRadius: 14,
              paddingVertical: 14,
              paddingHorizontal: 32,
            }}
          >
            <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>
              Open Settings
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => safeBack(router)}
            style={{ marginTop: 16 }}
          >
            <Text style={{ color: "rgba(255,255,255,0.5)", fontSize: 14 }}>
              Go back
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    // First ask (or not yet decided) — no dismiss/bypass option here, Continue
    // must lead straight to the system permission prompt (App Review 5.1.1(iv)).
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#000",
          alignItems: "center",
          justifyContent: "center",
          padding: 32,
        }}
      >
        <Text
          style={{
            color: "#fff",
            fontSize: 20,
            fontWeight: "800",
            marginBottom: 12,
            textAlign: "center",
          }}
        >
          Camera Access Required
        </Text>
        <Text
          style={{
            color: "rgba(255,255,255,0.6)",
            fontSize: 14,
            textAlign: "center",
            marginBottom: 32,
          }}
        >
          MyExpense needs camera access to scan receipts for ITR12 compliance.
        </Text>
        <TouchableOpacity
          onPress={requestPermission}
          style={{
            backgroundColor: C.primary,
            borderRadius: 14,
            paddingVertical: 14,
            paddingHorizontal: 32,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>
            Continue
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      {/* CameraView does not support children: on iOS (SDK 58) the preview
          hides them. The overlay is a sibling laid over it instead. */}
      {isFocused ? <>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing}
        enableTorch={torchOn}
        onCameraReady={() => setCameraReady(true)}
      />
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {/* Top bar */}
        <View
          style={{
            paddingTop: 52,
            paddingHorizontal: 20,
            paddingBottom: 16,
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "rgba(0,0,0,0.5)",
          }}
        >
          <TouchableOpacity
            onPress={() => safeBack(router)}
            style={{
              marginRight: 16,
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: "rgba(255,255,255,0.15)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <IconSymbol name="xmark" size={18} color="#fff" />
          </TouchableOpacity>
          <Text
            style={{ flex: 1, color: "#fff", fontSize: 17, fontWeight: "700" }}
          >
            Scan Receipt
          </Text>
          <TouchableOpacity
            onPress={() => setTorchOn((v) => !v)}
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: torchOn ? C.brandTeal : "rgba(255,255,255,0.15)",
              alignItems: "center",
              justifyContent: "center",
              marginRight: 10,
            }}
          >
            <IconSymbol name="flashlight.on.fill" size={18} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleGallery}
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: "rgba(255,255,255,0.15)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <IconSymbol name="photo.fill" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* Viewfinder */}
        <View
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(0,0,0,0.45)",
            }}
          />
          <Animated.View
            style={{
              width: frameWidth,
              height: frameHeight,
              transform: [{ scale: captureAnim }],
            }}
          >
            <CornerBrackets color="#FCEAD9" size={28} thickness={3} />
          </Animated.View>
          <View
            style={{
              marginTop: 24,
              paddingHorizontal: 40,
              alignItems: "center",
            }}
          >
            {uploading ? (
              <View style={{ alignItems: "center" }}>
                <ActivityIndicator color={C.brandTeal} size="large" />
                <Text
                  style={{
                    color: C.brandTeal,
                    fontSize: 14,
                    fontWeight: "700",
                    marginTop: 8,
                  }}
                >
                  Uploading receipt…
                </Text>
              </View>
            ) : (
              <>
                <Text
                  style={{
                    color: "#fff",
                    fontSize: 14,
                    fontWeight: "600",
                    textAlign: "center",
                  }}
                >
                  Position receipt inside the frame
                </Text>
                <Text
                  style={{
                    color: "rgba(255,255,255,0.55)",
                    fontSize: 12,
                    marginTop: 6,
                    textAlign: "center",
                  }}
                >
                  Ensure good lighting for best results
                </Text>
              </>
            )}
          </View>
        </View>

        {/* Bottom controls */}
        <View
          style={{
            paddingBottom: Math.max(insets.bottom + 20, 40),
            paddingHorizontal: 40,
            paddingTop: 20,
            backgroundColor: "rgba(0,0,0,0.6)",
            alignItems: "center",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            {expenseId ? (
              // Attaching to an existing expense — nothing to "manually add",
              // just a same-sized spacer to keep the capture button centred.
              <View style={{ width: 44 }} />
            ) : (
              <TouchableOpacity
                onPress={() => router.push("/(tabs)/add-expense" as any)}
                style={{ alignItems: "center" }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    backgroundColor: "rgba(255,255,255,0.15)",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 4,
                  }}
                >
                  <IconSymbol name="pencil" size={20} color="#fff" />
                </View>
                <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 10 }}>
                  Manual
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={handleCapture}
              disabled={uploading || !cameraReady}
              style={{ alignItems: "center" }}
            >
              <View
                style={{
                  width: 78,
                  height: 78,
                  borderRadius: 39,
                  borderWidth: 4,
                  borderColor: uploading ? C.brandTeal : "#fff",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                {/* Mount/unmount the white disc rather than toggling its
                    backgroundColor — on Android, switching transparent → white
                    after mount can drop the borderRadius and draw a square. */}
                {uploading ? (
                  <ActivityIndicator color={C.brandTeal} />
                ) : (
                  <View
                    style={{
                      width: 62,
                      height: 62,
                      borderRadius: 31,
                      overflow: "hidden",
                      backgroundColor: C.white,
                      opacity: cameraReady ? 1 : 0.4,
                    }}
                  />
                )}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleGallery}
              disabled={uploading}
              style={{ alignItems: "center" }}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: "rgba(255,255,255,0.15)",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 4,
                }}
              >
                <IconSymbol name="photo.fill" size={20} color="#fff" />
              </View>
              <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 10 }}>
                Gallery
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
      </> : null}

      <AnnouncementModal
        visible={showAllowanceNotice}
        icon="camera.fill"
        iconColour={C.primary}
        eyebrow="Free plan"
        title={`You have ${FREE_USE_LIMIT} free uses`}
        subtitle={`${FREE_USES_SUMMARY} Upgrade to Pro anytime for no limits.`}
        primaryLabel="Got it"
        onPrimary={dismissAllowanceNotice}
        onClose={dismissAllowanceNotice}
      />

      <ConfirmModal
        visible={showUploadFailedChoice}
        title="Upload failed"
        message="Could not upload receipt. You can still add the expense manually."
        confirmLabel="Add manually"
        cancelLabel="Try again"
        destructive={false}
        icon="exclamationmark.triangle.fill"
        onConfirm={() => {
          setShowUploadFailedChoice(false);
          router.push("/(tabs)/add-expense" as any);
        }}
        onCancel={() => setShowUploadFailedChoice(false)}
      />
    </View>
  );
}
