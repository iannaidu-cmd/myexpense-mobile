// Phase 2, F13 (Activity): recent activity from the person's own records,
// newest first (lib/activityFeed.ts): receipts scanned, expenses and income
// added, trips logged, downloads and SARS dates coming up. Filters: All,
// Unread, Expenses, Alerts. "Mark all as read" is kept on the phone.
// Opens from "See all" on Home's Recent list (phase2_breaks).
import { MXHeader } from "@/components/MXHeader";
import { MXTabBar } from "@/components/MXTabBar";
import { showNotice } from "@/components/NoticeHost";
import { IconSymbol } from "@/components/ui/icon-symbol";
import {
  filterActivity,
  groupActivity,
  isUnread,
  timeLabel,
  type ActivityFilter,
  type ActivityItem,
  type ActivityKind,
} from "@/lib/activityFeed";
import { sarsDatesFor } from "@/lib/sarsDates";
import { isEnabled } from "@/lib/featureFlags";
import { activityService } from "@/services/activityService";
import { profileService } from "@/services/profileService";
import { payrollService } from "@/services/payrollService";
import { useSideRole } from "@/stores/companyStore";
import { useAuthStore } from "@/stores/authStore";
import { colour, radius, space } from "@/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const FILTERS: ActivityFilter[] = ["All", "Unread", "Expenses", "Alerts"];

const ICON: Record<ActivityKind, string> = {
  receipt: "camera.fill",
  expense: "doc.text.fill",
  income: "arrow.down.circle.fill",
  trip: "car.fill",
  logbook_export: "square.and.arrow.up",
  tax_pack_export: "square.and.arrow.up",
  sars_date: "calendar",
};

const rand = (n: number) => `R ${Math.round(n).toLocaleString("en-ZA")}`;

function Row({ item, unread, now, onPress, last }: { item: ActivityItem; unread: boolean; now: Date; onPress: () => void; last: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={{
        flexDirection: "row", alignItems: "flex-start", gap: 12,
        paddingVertical: 13, paddingHorizontal: 16,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: colour.borderLight,
      }}
    >
      <View style={{ width: 22, alignItems: "center", paddingTop: 1 }}>
        <IconSymbol name={ICON[item.kind] as any} size={18} color={item.kind === "sars_date" ? colour.warning : colour.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {unread && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colour.primary }} />}
          <Text style={{ flex: 1, fontSize: 14, fontWeight: unread ? "700" : "600", color: colour.text }} numberOfLines={1}>
            {item.title}
          </Text>
          <Text style={{ fontSize: 12, color: colour.textSub }}>{timeLabel(item.at, now)}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 3, gap: 8 }}>
          <Text style={{ flex: 1, fontSize: 12.5, color: colour.textSub }} numberOfLines={1}>{item.subtitle}</Text>
          {item.amount != null && item.amount > 0 && (
            <Text style={{ fontSize: 13, fontWeight: "700", color: colour.text }}>{rand(item.amount)}</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function RecentActivityFeedScreen() {
  const router = useRouter();
  const { user, hasSideIncome } = useAuthStore();
  const side = useSideRole();
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<ActivityFilter>("All");
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const at = new Date();
      // F3: a tax year on turnover tax shows the TT02 payments instead of IRP6.
      const prof = isEnabled("phase2_breaks") ? await profileService.getProfile(user.id).catch(() => null) : null;
      const ttRegisteredOn = prof?.turnover_tax_registered_on ?? null;
      const vatCategory = prof?.vat_registered ? (prof.vat_category ?? null) : null;
      const payroll = isEnabled("phase2_breaks") && side === "self_employed"
        ? await payrollService.personPayrollDates(user.id).catch(() => null)
        : null;
      const dates = sarsDatesFor({ earningType: side, hasSideIncome, turnoverTaxRegisteredOn: ttRegisteredOn, payroll, vatCategory });
      const [list, read] = await Promise.all([activityService.load(user.id, dates, at), activityService.readAt(user.id)]);
      setNow(at);
      setItems(list);
      setReadAt(read);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [user, side, hasSideIncome]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const unreadCount = (items ?? []).filter((a) => isUnread(a, readAt)).length;
  const shown = items ? filterActivity(items, filter, readAt) : [];
  const groups = groupActivity(shown, now);

  const markAll = async () => {
    if (!user) return;
    const at = new Date();
    await activityService.markAllRead(user.id, at).catch(() => {});
    setReadAt(at);
    showNotice({ title: "All marked as read.", tone: "success" });
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colour.background }}>
      <StatusBar barStyle="dark-content" />
      <MXHeader title="Activity" showBack />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space["5xl"] }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.md }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {FILTERS.map((f) => {
              const on = filter === f;
              return (
                <TouchableOpacity
                  key={f}
                  onPress={() => setFilter(f)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={{
                    paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill,
                    backgroundColor: on ? colour.primary : colour.white,
                    borderWidth: 1, borderColor: on ? colour.primary : colour.border,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "600", color: on ? colour.white : colour.text }}>
                    {f === "Unread" && unreadCount > 0 ? `Unread (${unreadCount})` : f}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        {items && unreadCount > 0 && (
          <TouchableOpacity onPress={markAll} style={{ alignSelf: "flex-start", marginBottom: space.sm }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: colour.primary }}>Mark all as read</Text>
          </TouchableOpacity>
        )}

        {items === null && !failed && <ActivityIndicator color={colour.primary} style={{ marginTop: space.xl }} />}

        {failed && (
          <View style={{ paddingVertical: space.xl }}>
            <Text style={{ fontSize: 14, color: colour.text }}>We couldn&apos;t load your activity. Check your internet connection and try again.</Text>
            <TouchableOpacity onPress={load} style={{ marginTop: space.md }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: colour.primary }}>Try again</Text>
            </TouchableOpacity>
          </View>
        )}

        {items && items.length === 0 && (
          <View style={{ alignItems: "center", paddingVertical: 48 }}>
            <IconSymbol name="tray.full.fill" size={32} color={colour.textHint} />
            <Text style={{ fontSize: 16, fontWeight: "700", color: colour.text, marginTop: 14 }}>No activity yet</Text>
            <Text style={{ fontSize: 13.5, color: colour.textSub, marginTop: 6, textAlign: "center" }}>
              Add income, an expense or a trip and it shows up here.
            </Text>
          </View>
        )}

        {items && items.length > 0 && groups.length === 0 && (
          <Text style={{ fontSize: 13.5, color: colour.textSub, paddingVertical: space.xl }}>Nothing here for this filter.</Text>
        )}

        {groups.map((g) => (
          <View key={g.label} style={{ marginBottom: space.md }}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: colour.textSub, marginBottom: 8, marginTop: 4 }}>{g.label}</Text>
            <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight }}>
              {g.items.map((a, i) => (
                <Row
                  key={a.key}
                  item={a}
                  unread={isUnread(a, readAt)}
                  now={now}
                  last={i === g.items.length - 1}
                  onPress={() => router.push(a.route as any)}
                />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
      <MXTabBar />
    </SafeAreaView>
  );
}
