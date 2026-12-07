import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Guards WCAG AA (4.5:1) for every text/background pair the UI uses, in both
// themes, so a rebrand in app/theme.css can't silently break accessibility.
const css = readFileSync(path.resolve(__dirname, "../app/theme.css"), "utf8");
const tokens: Record<string, [string, string]> = {};
for (const m of css.matchAll(/--pb-([\w-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)) {
  tokens[m[1]] = [m[2], m[3]];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS: [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["fg-muted", "surface"],
  ["fg-muted", "bg"],
  ["fg-muted", "surface-muted"],
  ["fg-subtle", "surface"],
  ["fg-subtle", "bg"],
  ["fg-subtle", "surface-muted"],
  ["accent", "surface"],
  ["accent", "bg"],
  ["accent-contrast", "accent"],
  ["accent-soft-fg", "accent-soft"],
  ["ok", "surface"],
  ["warn", "surface"],
  ["risk", "surface"],
  ["ok", "surface-muted"],
  ["warn", "surface-muted"],
  ["risk", "surface-muted"],
  ["surface", "risk"],
  ["ok-strong", "ok-soft"],
  ["warn-strong", "warn-soft"],
  ["risk-strong", "risk-soft"],
  ["neutral-strong", "neutral-soft"],
];

describe("theme tokens meet WCAG AA", () => {
  for (const [fg, bg] of PAIRS) {
    for (const [i, theme] of [
      [0, "light"],
      [1, "dark"],
    ] as const) {
      it(`${theme}: ${fg} on ${bg}`, () => {
        expect(tokens[fg], `missing token --pb-${fg}`).toBeDefined();
        expect(tokens[bg], `missing token --pb-${bg}`).toBeDefined();
        expect(contrast(tokens[fg][i], tokens[bg][i])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
