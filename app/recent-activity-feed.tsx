import { MXTabBar } from "@/components/MXTabBar";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { colour } from "@/tokens";
import { NavigationProp } from "expo-router/react-navigation";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { safeBack } from "@/lib/navigation";

interface Props {
  navigation?: NavigationProp<any>;
}

// ─── Single alias so existing references compile unchanged ────────────────────
const C = colour;

function PhoneShell({
  children,
}: {
  children: React.ReactNode;
  navigation?: NavigationProp<any>;
}) {
  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      <MXTabBar />
    </View>
  );
}

type ActivityType =
  | "expense_added"
  | "receipt_scanned"
  | "report_generated"
  | "deadline"
  | "budget_alert"
  | "export"
  | "login";

interface Activity {
  id: number;
  type: ActivityType;
  title: string;
  subtitle: string;
  time: string;
  date: string;
  amount?: string;
  read: boolean;
  navTarget?: string;
}

// Phase 2 scaffold: no activity source is wired up yet, so the feed stays
// empty rather than showing made-up entries. Fill this from real records.
const ACTIVITIES: Activity[] = [];

const TYPE_META: Record<
  ActivityType,
  { icon: string; color: string; bg: string }
> = {
  expense_added:    { icon: "doc.fill",                      color: C.primary,  bg: "transparent"  },
  receipt_scanned:  { icon: "camera.fill",                   color: C.brandTeal,  bg: "transparent" },
  report_generated: { icon: "chart.bar.fill",                color: C.textSub,    bg: "transparent"         },
  deadline:         { icon: "calendar",                      color: C.warning,    bg: "transparent"        },
  budget_alert:     { icon: "exclamationmark.triangle.fill", color: C.danger,     bg: "transparent"         },
  export:           { icon: "square.and.arrow.up.fill",      color: C.accentDeep, bg: "transparent"       },
  login:            { icon: "lock.fill",                     color: C.textSub,  bg: "transparent"   },
};

function ActivityRow({
  item,
  onPress,
}: {
  item: Activity;
  onPress: () => void;
}) {
  const meta = TYPE_META[item.type];
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        paddingHorizontal: 16,
        paddingVertical: 13,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
        backgroundColor: C.white,
      }}
    >
      <View style={{ position: "relative", marginRight: 14 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 12,
            backgroundColor: meta.bg,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <IconSymbol name={meta.icon as any} size={18} color={meta.color} />
        </View>
        {!item.read && (
          <View
            style={{
              position: "absolute",
              top: -2,
              right: -2,
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: C.brandTeal,
              borderWidth: 2,
              borderColor: C.white,
            }}
          />
        )}
      </View>

      <View style={{ flex: 1 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <Text
            style={{
              fontSize: 13,
              fontWeight: item.read ? "600" : "800",
              color: C.text,
              flex: 1,
              marginRight: 8,
            }}
          >
            {item.title}
          </Text>
          <Text style={{ fontSize: 11, color: C.textSub }}>{item.time}</Text>
        </View>
        <Text
          style={{
            fontSize: 12,
            color: C.textSub,
            marginTop: 3,
            lineHeight: 17,
          }}
        >
          {item.subtitle}
        </Text>
        {item.amount && (
          <View
            style={{
              marginTop: 6,
              alignSelf: "flex-start",
              backgroundColor: C.white, borderWidth: 1, borderColor: C.border,
              borderRadius: 8,
              paddingHorizontal: 8,
              paddingVertical: 3,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: C.primary }}>
              {item.amount}
            </Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

export default function RecentActivityFeedScreen({ navigation }: Props) {
  const router = useRouter();
  const [filter, setFilter] = useState<
    "All" | "Unread" | "Expenses" | "Alerts"
  >("All");
  const filters = ["All", "Unread", "Expenses", "Alerts"] as const;

  const unreadCount = ACTIVITIES.filter((a) => !a.read).length;

  const filtered = ACTIVITIES.filter((a) => {
    if (filter === "Unread") return !a.read;
    if (filter === "Expenses")
      return a.type === "expense_added" || a.type === "receipt_scanned";
    if (filter === "Alerts")
      return a.type === "budget_alert" || a.type === "deadline";
    return true;
  });

  // Group by date
  const groups: { date: string; items: Activity[] }[] = [];
  filtered.forEach((a) => {
    const last = groups[groups.length - 1];
    if (last && last.date === a.date) last.items.push(a);
    else groups.push({ date: a.date, items: [a] });
  });

  return (
    <PhoneShell navigation={navigation}>
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View
        style={{
          backgroundColor: C.primary,
          paddingTop: 47,
          paddingBottom: 28,
          paddingHorizontal: 20,
        }}
      >
        <TouchableOpacity
          onPress={() => safeBack(router)}
          style={{ marginBottom: 10 }}
        >
          <Text style={{ color: C.brandTeal, fontSize: 13 }}>‹ Home</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Text
              style={{
                color: C.brandTeal,
                fontSize: 12,
                fontWeight: "600",
                letterSpacing: 1,
              }}
            >
              DASHBOARD
            </Text>
            <Text
              style={{
                color: C.white,
                fontSize: 22,
                fontWeight: "800",
                marginTop: 4,
              }}
            >
              Activity Feed
            </Text>
          </View>
          {unreadCount > 0 && (
            <View
              style={{
                backgroundColor: C.brandTeal,
                borderRadius: 12,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text
                style={{ color: C.white, fontSize: 12, fontWeight: "700" }}
              >
                {unreadCount} new
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      <View
        style={{
          backgroundColor: C.background,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          marginTop: -16,
          paddingBottom: 30,
        }}
      >
        {/* Filter tabs */}
        <View
          style={{ paddingHorizontal: 16, paddingTop: 20, marginBottom: 12 }}
        >
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {filters.map((f) => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setFilter(f)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 20,
                    backgroundColor: filter === f ? C.primary : C.surface2,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: filter === f ? C.white : C.textSub,
                    }}
                  >
                    {f}
                    {f === "Unread" && unreadCount > 0
                      ? ` (${unreadCount})`
                      : ""}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>

        {/* Mark all read */}
        {unreadCount > 0 && (
          <TouchableOpacity style={{ paddingHorizontal: 16, marginBottom: 8 }}>
            <Text style={{ fontSize: 12, color: C.accentDeep, fontWeight: "600" }}>
              Mark all as read
            </Text>
          </TouchableOpacity>
        )}

        {/* Activity groups */}
        {groups.length === 0 ? (
          <View style={{ alignItems: "center", paddingVertical: 40 }}>
            <IconSymbol name="tray.fill" size={36} color={C.textHint} style={{ marginBottom: 12 } as any} />
            <Text
              style={{
                fontSize: 15,
                fontWeight: "700",
                color: C.text,
                marginTop: 12,
              }}
            >
              No activity
            </Text>
            <Text style={{ fontSize: 13, color: C.textSub, marginTop: 6 }}>
              Nothing here for this filter.
            </Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.date} style={{ marginBottom: 6 }}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  color: C.textSub,
                  letterSpacing: 0.8,
                  paddingHorizontal: 16,
                  paddingTop: 14,
                  paddingBottom: 8,
                }}
              >
                {group.date}
              </Text>
              <View
                style={{
                  backgroundColor: C.white,
                  borderTopWidth: 1,
                  borderBottomWidth: 1,
                  borderColor: C.border,
                  overflow: "hidden",
                }}
              >
                {group.items.map((item) => (
                  <ActivityRow
                    key={item.id}
                    item={item}
                    onPress={() =>
                      item.navTarget && router.push(item.navTarget as any)
                    }
                  />
                ))}
              </View>
            </View>
          ))
        )}
      </View>
    </PhoneShell>
  );
}
