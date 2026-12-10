// Line icons drawn for MyExpense (the Deductions and New trip designs), so
// they look the same on iOS and Android. 24×24, drawn in one colour.
// "deductions.tab" is the filled receipt used on the tab bar; IconSymbol
// renders it when given the name "custom.deductions".
import React from "react";
import { SvgXml } from "react-native-svg";

const LINE: Record<string, string> = {
  coins:
    '<ellipse cx="12" cy="6.5" rx="7" ry="2.5"/><path d="M5 6.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5M5 11.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.3 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z"/>',
  house: '<path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M3 9h18M12 9v11M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zM12 9c1.5-3 5-4 5-1.5S14 9 12 9z"/>',
  plane: '<path d="M21 3L3 10.5l7 2.5 2.5 7z"/><path d="M10 13l11-10"/>',
  car: '<path d="M4 16v-3l2-5h12l2 5v3z"/><path d="M4 16v2.5M20 16v2.5"/><path d="M7.5 13h.01M16.5 13h.01" stroke-width="2.6"/>',
  people:
    '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.8-3 2.9-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/><path d="M15.5 5.8a3 3 0 010 5.6M17.5 14.8c1.5.6 2.5 2 3 4.2"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
  cap: '<path d="M2.5 9L12 5l9.5 4-9.5 4z"/><path d="M6.5 11v4.5c1.5 1.3 3.4 2 5.5 2s4-.7 5.5-2V11"/>',
  globe:
    '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.7 5.4 3.7 8.5s-1.2 5.9-3.7 8.5c-2.5-2.6-3.7-5.4-3.7-8.5S9.5 6.1 12 3.5z"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};

const FILLED: Record<string, string> = {
  "deductions.tab":
    '<path d="M6 3h12a1 1 0 011 1v16.5l-2.5-1.6-2.5 1.6-2-1.6-2 1.6-2.5-1.6L5 20.5V4a1 1 0 011-1zm2.5 5v1.8h7V8zm0 4v1.8h7V12z"/>',
};

export type BrandIconName = keyof typeof LINE | keyof typeof FILLED;

export function hasBrandIcon(name: string): boolean {
  return name in LINE || name in FILLED;
}

export function BrandIcon({
  name,
  size = 24,
  color,
  strokeWidth = 1.8,
}: {
  name: BrandIconName | string;
  size?: number;
  color: string;
  strokeWidth?: number;
}) {
  const filled = FILLED[name];
  const xml = filled
    ? `<svg viewBox="0 0 24 24" fill="${color}">${filled}</svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${LINE[name] ?? ""}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}
