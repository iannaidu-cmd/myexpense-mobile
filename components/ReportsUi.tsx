// Reports building blocks, shared by the freelancer, company and employee
// Reports tabs: the overview chart and period tabs, the three figure cards,
// the purple tax strip and the list of reports. Reports looks like Reports
// for everyone, and nothing like Home.
import { IconSymbol, type IconSymbolName } from "@/components/ui/icon-symbol";
import { colour, radius } from "@/tokens";
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import Svg, { G, Rect, Text as SvgText } from "react-native-svg";

export const fmtShort = (n: number) => {
  if (n >= 1_000_000) return `R ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `R ${(n / 1_000).toFixed(0)}k`;
  return `R ${n.toFixed(0)}`;
};

// ── Stacked bar chart ─────────────────────────────────────────────────────────

export function StackedBarChart({
  data,
  expenseColour = colour.danger,
  fmt = fmtShort,
}: {
  data: { label: string; income: number; expense: number; highlight: boolean }[];
  /** Colour of the top (second) series. */
  expenseColour?: string;
  /** Formats the highlighted bar's label. */
  fmt?: (n: number) => string;
}) {
  const CHART_W = 300;
  const BAR_H = 120;
  const LABEL_H = 18;
  const TOOLTIP_H = 24;
  const TOTAL_H = BAR_H + LABEL_H + TOOLTIP_H; // 162
  const GAP = 5;
  const n = data.length;
  if (n === 0) return null;
  const barW = (CHART_W - GAP * (n - 1)) / n;
  const maxVal = Math.max(...data.map((d) => d.income + d.expense), 1);
  const hlIdx = data.findIndex((d) => d.highlight);

  // Wrap in a View with aspectRatio so the SVG gets an explicit height on
  // Android — without this the SVG collapses to 0px and no bars are visible.
  return (
    <View style={{ width: "100%", aspectRatio: CHART_W / TOTAL_H }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${CHART_W} ${TOTAL_H}`}>
        {data.map((d, i) => {
          const x = i * (barW + GAP);
          const incH = Math.max((d.income / maxVal) * BAR_H, d.income > 0 ? 3 : 0);
          const expH = Math.max((d.expense / maxVal) * BAR_H, d.expense > 0 ? 3 : 0);
          const totalH = incH + expH;
          const isHl = i === hlIdx;
          const barTop = TOOLTIP_H + BAR_H - totalH;

          return (
            <G key={i}>
              {isHl && d.income > 0 && (
                <>
                  <Rect x={x + barW / 2 - 24} y={TOOLTIP_H - 20} width={48} height={16} rx={4} fill={colour.text} />
                  <SvgText x={x + barW / 2} y={TOOLTIP_H - 8} textAnchor="middle" fontSize={7} fontWeight="700" fill={colour.white}>
                    {fmt(d.income)}
                  </SvgText>
                </>
              )}
              {expH > 0 && (
                <Rect x={x} y={barTop} width={barW} height={expH} rx={3} fill={expenseColour} opacity={0.85} />
              )}
              <Rect x={x} y={barTop + expH} width={barW} height={incH} rx={3} fill={colour.primary} opacity={isHl ? 1 : 0.65} />
              <SvgText
                x={x + barW / 2}
                y={TOOLTIP_H + BAR_H + 14}
                textAnchor="middle"
                fontSize={9}
                fill={isHl ? colour.text : colour.textSub}
                fontWeight={isHl ? "700" : "400"}
              >
                {d.label}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

// ── Periods ───────────────────────────────────────────────────────────────────

export type Period = "1M" | "3M" | "6M" | "YTD" | "FY";
export const PERIODS: Period[] = ["1M", "3M", "6M", "YTD", "FY"];

export type MonthRow = { label: string; monthStr: string; income: number; expense: number };

/** The last 12 calendar months, each with its two values. */
export function last12Months(value: (monthStr: string) => { income: number; expense: number }): MonthRow[] {
  const now = new Date();
  return Array.from({ length: 12 }, (_, k) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (11 - k), 1);
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { label: d.toLocaleString("en-ZA", { month: "short" }), monthStr, ...value(monthStr) };
  });
}

/** The months in the chosen period, the same span before it, and its labels. */
export function usePeriodSlice(months: MonthRow[], taxYear: string, initial: Period = "6M") {
  const [period, setPeriod] = useState<Period>(initial);
  const slice = (() => {
    switch (period) {
      case "1M": return months.slice(-1);
      case "3M": return months.slice(-3);
      case "6M": return months.slice(-6);
      case "YTD": return months.filter((m) => m.monthStr.startsWith(`${new Date().getFullYear()}-`));
      case "FY": {
        const start = parseInt(taxYear.split("/")[0], 10);
        return months.filter((m) => m.monthStr >= `${start}-03` && m.monthStr <= `${start + 1}-02`);
      }
    }
  })();
  const len = slice.length;
  const prev = period === "1M" || period === "3M" || period === "6M" ? months.slice(-(len * 2), -len) : [];
  const hl = slice.length > 0
    ? slice.reduce((best, m, i) => (m.income > slice[best].income ? i : best), slice.length - 1)
    : 0;
  const chart = slice.map((m, i) => ({ ...m, highlight: i === hl }));
  const range = slice.length === 0 ? "" : slice.length === 1
    ? slice[0].label
    : `${slice[0].label} to ${slice[slice.length - 1].label}`;
  const title = {
    "1M": "1-month overview", "3M": "3-month overview", "6M": "6-month overview", YTD: "Year to date", FY: "Full year",
  }[period];
  return { period, setPeriod, slice, prev, chart, range, title };
}

/** Change against the same span before, in whole percent; null when there's nothing to compare. */
export function trend(now: number, before: number): number | null {
  return before !== 0 ? Math.round(((now - before) / Math.abs(before)) * 100) : null;
}

// ── Header pill ───────────────────────────────────────────────────────────────

export function YearPill({ taxYear, onPress }: { taxYear: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Tax year ${taxYear}, change`}
      style={{
        flexDirection: "row", alignItems: "center", gap: 6,
        paddingHorizontal: 10, paddingVertical: 5,
        borderRadius: 100, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.border,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colour.primary }} />
      <Text style={{ fontSize: 11, fontWeight: "600", color: colour.accentDeep }}>{taxYear}</Text>
    </TouchableOpacity>
  );
}

// ── Overview card + period tabs ───────────────────────────────────────────────

export function OverviewCard({
  title, value, sub, legend, data, expenseColour, fmt,
}: {
  title: string;
  value: string;
  sub: string;
  legend: { colour: string; label: string }[];
  data: { label: string; income: number; expense: number; highlight: boolean }[];
  expenseColour?: string;
  fmt?: (n: number) => string;
}) {
  return (
    <View style={{ backgroundColor: colour.white, borderRadius: radius.xl, padding: 18, marginTop: 12, marginBottom: 14, borderWidth: 1, borderColor: colour.borderLight }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ fontSize: 10, fontWeight: "700", color: colour.textSub, letterSpacing: 1, textTransform: "uppercase" }}>{title}</Text>
          <Text style={{ fontSize: 28, fontWeight: "800", color: colour.text, letterSpacing: -1, marginTop: 4 }}>{value}</Text>
          <Text style={{ fontSize: 11, color: colour.textSub, marginTop: 2 }}>{sub}</Text>
        </View>
        <View style={{ gap: 4, alignItems: "flex-end" }}>
          {legend.map((l) => (
            <View key={l.label} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: l.colour }} />
              <Text style={{ fontSize: 9.5, color: colour.textSub, fontWeight: "500" }}>{l.label}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={{ marginTop: 14 }}>
        <StackedBarChart data={data} expenseColour={expenseColour} fmt={fmt} />
      </View>
    </View>
  );
}

export function PeriodTabs({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: colour.white, borderRadius: 100, padding: 3, marginBottom: 14, borderWidth: 1, borderColor: colour.borderLight }}>
      {PERIODS.map((p) => (
        <TouchableOpacity
          key={p}
          onPress={() => onChange(p)}
          style={{ flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 100, backgroundColor: value === p ? colour.primary : "transparent" }}
        >
          <Text style={{ fontSize: 12, fontWeight: "600", color: value === p ? colour.white : colour.textSub }}>{p}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ── Three figure cards ────────────────────────────────────────────────────────

export type FigureCard = {
  label: string;
  value: string;
  /** Small line under the figure. */
  note?: string;
  noteTone?: "good" | "due" | "muted";
  onPress?: () => void;
};

const NOTE_TONE = { good: colour.statusGood, due: colour.statusDue, muted: colour.textSub };

export function FigureRow({ cards }: { cards: FigureCard[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
      {cards.map((c) => (
        <TouchableOpacity
          key={c.label}
          disabled={!c.onPress}
          onPress={c.onPress}
          activeOpacity={0.8}
          style={{ flex: 1, backgroundColor: colour.white, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: colour.borderLight }}
        >
          <Text style={{ fontSize: 9, fontWeight: "600", color: colour.textSub, letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 6 }}>
            {c.label}
          </Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 17, fontWeight: "800", letterSpacing: -0.5, color: colour.text }}>
            {c.value}
          </Text>
          {!!c.note && (
            <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: "700", color: NOTE_TONE[c.noteTone ?? "muted"], marginTop: 3 }}>
              {c.note}
            </Text>
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ── Purple tax strip ──────────────────────────────────────────────────────────

export function TaxStrip({
  kicker, amount, note, badges, onPress,
}: {
  kicker: string;
  amount: string;
  note?: string;
  /** Up to two small figures on the right. */
  badges: { value: string; label: string; onPress?: () => void }[];
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity
      disabled={!onPress}
      onPress={onPress}
      activeOpacity={0.85}
      style={{
        backgroundColor: colour.primary, borderRadius: radius.md, padding: 16, paddingHorizontal: 18,
        marginBottom: 14, flexDirection: "row", alignItems: "center", gap: 10, overflow: "hidden",
      }}
    >
      <View style={{ position: "absolute", width: 100, height: 100, borderRadius: 50, backgroundColor: "rgba(255,255,255,0.12)", top: -30, right: -20 }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 10, fontWeight: "600", color: "rgba(255,255,255,0.7)", letterSpacing: 0.5, marginBottom: 4, textTransform: "uppercase" }}>
          {kicker}
        </Text>
        <Text style={{ fontSize: 24, fontWeight: "800", color: colour.white, letterSpacing: -1 }}>{amount}</Text>
        {!!note && <Text style={{ fontSize: 10.5, color: "rgba(255,255,255,0.7)", marginTop: 2 }}>{note}</Text>}
      </View>
      {badges.length > 0 && (
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          {badges.map((b) => (
            <TouchableOpacity
              key={b.label}
              disabled={!b.onPress}
              onPress={b.onPress}
              accessibilityLabel={`${b.label} ${b.value}`}
              style={{ backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 8, padding: 6, paddingHorizontal: 10, alignItems: "flex-end" }}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: colour.white }}>{b.value}</Text>
              <Text style={{ fontSize: 8, color: "rgba(255,255,255,0.6)", marginTop: 1, textTransform: "uppercase" }}>{b.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </TouchableOpacity>
  );
}

// ── List of reports ───────────────────────────────────────────────────────────

export type ReportRow = {
  icon: IconSymbolName;
  tone: "primary" | "teal" | "gold";
  title: string;
  sub: string;
  /** Short status on the right, e.g. "Ready" or "R 8 450". */
  aside?: string;
  asideTone?: "good" | "due" | "muted" | "plain";
  onPress: () => void;
};

const ROW_TONE = {
  primary: { bg: colour.primary, fg: colour.white },
  teal: { bg: colour.brandTeal, fg: colour.noir },
  gold: { bg: colour.gold, fg: colour.noir },
};
const ASIDE_TONE = { good: colour.statusGood, due: colour.statusDue, muted: colour.textSub, plain: colour.text };

export function ReportList({ rows }: { rows: ReportRow[] }) {
  return (
    <>
      <Text style={{ fontSize: 15, fontWeight: "800", color: colour.text, marginBottom: 8, marginLeft: 2 }}>Reports</Text>
      <View style={{ backgroundColor: colour.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colour.borderLight, overflow: "hidden", marginBottom: 14 }}>
        {rows.map((r, i) => (
          <TouchableOpacity
            key={r.title}
            onPress={r.onPress}
            activeOpacity={0.7}
            style={{
              flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 14,
              borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colour.borderLight,
            }}
          >
            <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: ROW_TONE[r.tone].bg, alignItems: "center", justifyContent: "center" }}>
              <IconSymbol name={r.icon} size={18} color={ROW_TONE[r.tone].fg} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colour.text }}>{r.title}</Text>
              <Text numberOfLines={1} style={{ fontSize: 12.5, color: colour.textSub, marginTop: 1 }}>{r.sub}</Text>
            </View>
            {!!r.aside && (
              <Text style={{ fontSize: 13, fontWeight: "700", lineHeight: 17, textAlign: "right", color: ASIDE_TONE[r.asideTone ?? "plain"] }}>
                {r.aside}
              </Text>
            )}
            <IconSymbol name="chevron.right" size={13} color={colour.textHint} />
          </TouchableOpacity>
        ))}
      </View>
    </>
  );
}
