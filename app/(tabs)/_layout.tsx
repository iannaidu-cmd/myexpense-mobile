import { IconSymbol } from "@/components/ui/icon-symbol";
import { fabActionsFor, secondTabFor } from "@/lib/roles";
import { useKeepsLogbook, useMayTrackTrips } from "@/stores/travelCheckStore";
import { useAuthStore } from "@/stores/authStore";
import { useActiveCompany } from "@/stores/companyStore";
import { colour } from "@/tokens";
import { Tabs, useRouter } from "expo-router";
import type { BottomTabBarProps } from "expo-router/tabs";
import React, { useState } from "react";
import { Modal, Platform, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const TAB_CONFIG: {
  name: string;
  label: string | null;
  icon: string;
  isFab?: boolean;
}[] = [
  { name: "index",       label: "Home",    icon: "house.fill"            },
  { name: "add-expense", label: "Track",   icon: "car.fill"              },
  { name: "scan",        label: null,      icon: "plus",       isFab: true },
  { name: "reports",     label: "Reports", icon: "chart.bar.fill"        },
  { name: "settings",    label: "Me",      icon: "person.fill"           },
];

// The add menu and second tab depend on how the person earns (lib/roles.ts).
// With the Phase 2 flags off they are the live ones.

function CustomTabBar({
  state,
  emitter,
  navigateToTab,
  onFabPress,
}: BottomTabBarProps & {
  onFabPress: () => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const earningType = useAuthStore((s) => s.earningType);
  const keepsLogbook = useKeepsLogbook();
  const companyOpen = !!useActiveCompany();
  const secondTab = secondTabFor(earningType, keepsLogbook, companyOpen);
  const bp = Platform.OS === "ios" ? insets.bottom : Math.max(insets.bottom, 8);

  const fabShadow =
    Platform.OS === "ios"
      ? {
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.12,
          shadowRadius: 6,
        }
      : { elevation: 10 };

  return (
    <>
      <View
        style={{
          backgroundColor: colour.white,
          borderTopWidth: 1,
          borderTopColor: colour.borderLight,
          flexDirection: "row",
          paddingBottom: bp,
          height: 56 + bp,
          overflow: Platform.OS === "ios" ? "visible" : undefined,
        }}
      >
        {(state.routes as any[]).map((route: any, index: number) => {
          const tab = TAB_CONFIG.find((t) => t.name === route.name);
          if (!tab) return null;
          const isFocused = state.index === index;

          const onPress = () => {
            if (tab.isFab) {
              onFabPress();
              return;
            }
            if (tab.name === "add-expense") {
              router.push(secondTab.route as any);
              return;
            }
            // SDK 58 tab bars get emitter/navigateToTab instead of navigation.
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          if (tab.isFab) {
            return (
              <View
                key={route.key}
                style={{ flex: 1, alignItems: "center", overflow: Platform.OS === "ios" ? "visible" : undefined }}
              >
                <TouchableOpacity
                  onPress={onPress}
                  activeOpacity={0.85}
                  style={{
                    position: "absolute",
                    top: -18,
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    backgroundColor: colour.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 4,
                    borderColor: colour.white,
                    ...fabShadow,
                  }}
                >
                  <IconSymbol name="camera.aperture" size={22} color={colour.white} />
                </TouchableOpacity>
              </View>
            );
          }

          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              activeOpacity={0.7}
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingTop: 8,
              }}
            >
              <IconSymbol
                name={(tab.name === "add-expense" ? secondTab.icon : tab.icon) as any}
                size={20}
                color={isFocused ? colour.primary : colour.navInactive}
              />
              <Text
                style={{
                  fontSize: 10,
                  fontFamily: "Inter_500Medium",
                  color: isFocused ? colour.text : colour.navInactive,
                  marginTop: 3,
                  alignSelf: "stretch",
                  textAlign: "center",
                }}
              >
                {tab.name === "add-expense" ? secondTab.label : tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [fabOpen, setFabOpen] = useState(false);
  const fabActions = fabActionsFor(useAuthStore((s) => s.earningType), useMayTrackTrips());
  const bp = Platform.OS === "ios" ? insets.bottom : Math.max(insets.bottom, 8);

  const fabShadow =
    Platform.OS === "ios"
      ? {
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.12,
          shadowRadius: 6,
        }
      : { elevation: 10 };

  const handleFabAction = (route: string) => {
    setFabOpen(false);
    router.push(route as any);
  };

  return (
    <>
      <Tabs
        tabBar={(props) => (
          <CustomTabBar {...props} onFabPress={() => setFabOpen(true)} />
        )}
        screenOptions={{ headerShown: false }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="add-expense" />
        <Tabs.Screen name="scan" />
        <Tabs.Screen name="reports" />
        <Tabs.Screen name="settings" />
      </Tabs>

      {/* Modal lives outside the tab bar view hierarchy to avoid Android
          getChildDrawingOrder crash (Fabric / New Architecture) */}
      <Modal
        visible={fabOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setFabOpen(false)}
      >
        <View style={{ flex: 1 }}>
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }}
            activeOpacity={1}
            onPress={() => setFabOpen(false)}
          />

          <View
            style={{
              position: "absolute",
              bottom: 86 + bp,
              left: 16,
              right: 16,
              backgroundColor: colour.white,
              borderRadius: 20,
              overflow: "hidden",
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.12,
              shadowRadius: 24,
              elevation: 12,
            }}
          >
            {fabActions.map((action, index) => (
              <TouchableOpacity
                key={action.route}
                onPress={() => handleFabAction(action.route)}
                activeOpacity={0.7}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  gap: 14,
                  borderTopWidth: index > 0 ? 1 : 0,
                  borderTopColor: colour.borderLight,
                }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    backgroundColor: colour.primary,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <IconSymbol name={action.icon as any} size={20} color={colour.white} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: "Inter_500Medium", fontSize: 15, color: colour.text }}>
                    {action.label}
                  </Text>
                  <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12, color: colour.navInactive, marginTop: 2 }}>
                    {action.subtitle}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <View
            style={{
              position: "absolute",
              bottom: 22 + bp,
              alignSelf: "center",
            }}
          >
            <TouchableOpacity
              onPress={() => setFabOpen(false)}
              activeOpacity={0.85}
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: colour.primary,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 4,
                borderColor: colour.white,
                ...fabShadow,
              }}
            >
              <IconSymbol name="xmark" size={22} color={colour.white} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}
