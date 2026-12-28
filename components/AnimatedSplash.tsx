// ─── AS Opening screen (Phase 2) ──────────────────────────────────────────────
// Replaces the static logo splash in Phase 2 builds. Follows the prototype
// (v3.2, screen AS-1), slowed down (see SLOW below), at the prototype's own geometry scaled
// so the mark is 39% of the screen wide, the same as the live splash:
//
//   0.1s / 0.3s  the two navy bars of the "e" drop in (0.7s ease-in fall),
//                each with a 6px settle when it lands
//   1.12s        the teal-to-blue smile draws left to right (0.6s)
//   1.7s         the mark shrinks into its place in the wordmark (0.75s)
//   1.85s        the wordmark opens from the centre (0.8s)
//   2.35s        "Tax records made easy" fades up (0.7s)
//   3.4s         the whole screen fades into the next one (0.45s)
//
// The fade waits for `ready` (the session check in app/_layout.tsx), so the
// screen behind is already the right one: intro on a new install, Home when
// signed in, sign in when the session has expired. A new install now goes
// straight to the welcome screen (the intro screen was dropped). Tap anywhere to skip to
// the end. With reduced motion on, the finished logo shows briefly instead.
// It's mounted once per launch by the root layout, so it plays on a cold
// start only.
// ─────────────────────────────────────────────────────────────────────────────

import { colour } from "@/tokens";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

const WORDMARK = require("@/assets/images/wordmark.png");
const WORDMARK_RATIO = 117 / 640; // height / width of wordmark.png

// Prototype units (the mark's viewBox is 152 x 142, the wordmark 230 wide).
const MARK_W = 152;
const MARK_H = 142;
const WORD_W = 230;
const SMILE_LENGTH = 220; // stroke-dasharray in the prototype

const EASE = Easing.bezier(0.16, 1, 0.3, 1);
const FALL = Easing.bezier(0.55, 0, 1, 0.45);
const SETTLE = Easing.out(Easing.quad);

// Ian asked for a slower entrance (28 Dec 2026): every step runs 1.4 times
// the prototype's timing, in the same order. The final fade is unchanged.
const SLOW = 1.4;
const t = (ms: number) => Math.round(ms * SLOW);

const FINISHED_AT_MS = t(3400); // when the prototype starts its fade out
const FADE_MS = 450;
const REDUCED_MOTION_HOLD_MS = 600;

const AnimatedPath = Animated.createAnimatedComponent(Path);

export function AnimatedSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const k = (width * 0.39) / MARK_W; // prototype unit → screen points
  const cx = width / 2;
  const cy = height / 2;

  const bar1Y = useSharedValue(-260 * k);
  const bar2Y = useSharedValue(-260 * k);
  const bar1Op = useSharedValue(0);
  const bar2Op = useSharedValue(0);
  const smile = useSharedValue(SMILE_LENGTH);
  const shrink = useSharedValue(0);
  const open = useSharedValue(0);
  const tag = useSharedValue(0);
  const screen = useSharedValue(1);

  const [finished, setFinished] = useState(false);
  const fading = useRef(false);

  const all: SharedValue<number>[] = [bar1Y, bar2Y, bar1Op, bar2Op, smile, shrink, open, tag];

  function jumpToEnd() {
    all.forEach((v) => cancelAnimation(v));
    bar1Y.value = 0;
    bar2Y.value = 0;
    bar1Op.value = 1;
    bar2Op.value = 1;
    smile.value = 0;
    shrink.value = 1;
    open.value = 1;
    tag.value = 1;
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          jumpToEnd();
          timer = setTimeout(() => setFinished(true), REDUCED_MOTION_HOLD_MS);
          return;
        }
        const drop = (y: SharedValue<number>, op: SharedValue<number>, delay: number) => {
          op.value = withDelay(delay, withTiming(1, { duration: t(84) }));
          y.value = withDelay(
            delay,
            withSequence(
              withTiming(0, { duration: t(700), easing: FALL }),
              withTiming(-6 * k, { duration: t(144), easing: SETTLE }),
              withTiming(0, { duration: t(176), easing: SETTLE }),
            ),
          );
        };
        drop(bar1Y, bar1Op, t(100));
        drop(bar2Y, bar2Op, t(300));
        smile.value = withDelay(t(1120), withTiming(0, { duration: t(600), easing: EASE }));
        shrink.value = withDelay(t(1700), withTiming(1, { duration: t(750), easing: EASE }));
        open.value = withDelay(t(1850), withTiming(1, { duration: t(800), easing: EASE }));
        tag.value = withDelay(t(2350), withTiming(1, { duration: t(700), easing: EASE }));
        timer = setTimeout(() => setFinished(true), FINISHED_AT_MS);
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // Runs once on mount; the geometry (k) is fixed for the splash's short life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!finished || !ready || fading.current) return;
    fading.current = true;
    screen.value = withTiming(0, { duration: FADE_MS, easing: Easing.ease }, (done) => {
      if (done) runOnJS(onDone)();
    });
  }, [finished, ready, onDone, screen]);

  function skip() {
    if (finished) return;
    jumpToEnd();
    setFinished(true);
  }

  const screenStyle = useAnimatedStyle(() => ({ opacity: screen.value }));
  const bar1Style = useAnimatedStyle(() => ({
    opacity: bar1Op.value,
    transform: [{ translateY: bar1Y.value }],
  }));
  const bar2Style = useAnimatedStyle(() => ({
    opacity: bar2Op.value,
    transform: [{ translateY: bar2Y.value }],
  }));
  const markStyle = useAnimatedStyle(() => ({
    opacity: 1 - shrink.value,
    transform: [
      { translateX: 32 * k * shrink.value },
      { translateY: -1 * k * shrink.value },
      { scale: 1 - 0.8 * shrink.value },
    ],
  }));
  const wordStyle = useAnimatedStyle(() => ({ width: WORD_W * k * open.value }));
  const tagStyle = useAnimatedStyle(() => ({
    opacity: tag.value,
    transform: [{ translateY: 8 * (1 - tag.value) }],
  }));
  const smileProps = useAnimatedProps(() => ({ strokeDashoffset: smile.value }));

  const bar = (y: number) => ({
    position: "absolute" as const,
    left: 9 * k,
    top: y * k,
    width: 134 * k,
    height: 19 * k,
    borderRadius: 9.5 * k,
    backgroundColor: colour.brandNavy,
  });

  const wordW = WORD_W * k;
  const wordH = wordW * WORDMARK_RATIO;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.screen, screenStyle]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={skip}
        accessibilityRole="button"
        accessibilityLabel="MyExpense. Tax records made easy. Tap to skip."
      >
        {/* The e mark: two bars and the smile */}
        <Animated.View
          style={[
            { position: "absolute", left: cx - (MARK_W * k) / 2, top: cy - (MARK_H * k) / 2, width: MARK_W * k, height: MARK_H * k },
            markStyle,
          ]}
        >
          <Animated.View style={[bar(4), bar1Style]} />
          <Animated.View style={[bar(44), bar2Style]} />
          <Svg width={MARK_W * k} height={MARK_H * k} viewBox={`0 0 ${MARK_W} ${MARK_H}`} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="asSmile" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={colour.smileTeal} />
                <Stop offset="0.55" stopColor={colour.smileTeal} />
                <Stop offset="1" stopColor={colour.smileBlue} />
              </LinearGradient>
            </Defs>
            <AnimatedPath
              d="M10 98 Q76 160 142 98"
              fill="none"
              stroke="url(#asSmile)"
              strokeWidth={18}
              strokeLinecap="round"
              strokeDasharray={SMILE_LENGTH}
              animatedProps={smileProps}
            />
          </Svg>
        </Animated.View>

        {/* The wordmark, opening from the centre */}
        <View style={{ position: "absolute", left: 0, right: 0, top: cy - 21 * k, height: wordH, alignItems: "center" }}>
          <Animated.View style={[{ height: wordH, overflow: "hidden", alignItems: "center", justifyContent: "center" }, wordStyle]}>
            <Image source={WORDMARK} style={{ width: wordW, height: wordH }} resizeMode="contain" accessibilityIgnoresInvertColors />
          </Animated.View>
        </View>

        <Animated.View style={[{ position: "absolute", left: 0, right: 0, top: cy + 36 * k }, tagStyle]}>
          <Text style={styles.tag}>Tax records made easy</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colour.splashCream, zIndex: 100 },
  tag: {
    textAlign: "center",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: colour.textSub,
  },
});
