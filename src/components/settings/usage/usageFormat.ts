import { useEffect, useState } from "react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { PROVIDERS, type ProviderId } from "@/lib/models";
import { compactTokens } from "@/lib/usageStats";

export type UsageRange = "7" | "30" | "90" | "all";
/** "All time" reaches back a year: the heatmap's span, and about what the log keeps. */
export const RANGE_DAYS: Record<UsageRange, number> = { "7": 7, "30": 30, "90": 90, all: 365 };

/** Each provider's colour in the charts. Single-colour brands use the text colour so they stay
 *  visible in both themes. */
const PROVIDER_HUE: Partial<Record<string, string>> = {
  "claude-code": "#d97757",
  anthropic: "#d97757",
  "codex-cli": "#10a37f",
  openai: "#10a37f",
  "antigravity-cli": "#4285f4",
  google: "#4285f4",
  "deepseek-cli": "#4d6bfe",
  deepseek: "#4d6bfe",
  mistral: "#fa520f",
  qwen: "#615ced",
  zen: "#a78bfa",
};
const FALLBACK_HUES = ["#a78bfa", "#f59e0b", "#14b8a6", "#ec4899", "#84cc16", "#06b6d4"];

export function providerHue(provider: string, index = 0): string {
  return PROVIDER_HUE[provider] ?? (provider ? FALLBACK_HUES[index % FALLBACK_HUES.length] : "var(--text-500)");
}

/** A model's colour: its provider's, lighter for each further model of the same provider. */
export function modelHue(provider: string, nth: number, index: number): string {
  const base = providerHue(provider, index);
  if (nth === 0 || base.startsWith("var(")) return base;
  return `color-mix(in srgb, ${base} ${Math.max(35, 100 - nth * 22)}%, var(--bg-100))`;
}

export function providerName(provider: string, earlier: string): string {
  return provider ? (PROVIDERS[provider as ProviderId]?.name ?? provider) : earlier;
}

/** Numbers, money, days and durations in the app's language. */
export function useUsageFormat() {
  const t = useTranslations().usage;
  const locale = getLanguage();
  const units = { k: t.unitK, m: t.unitM, b: t.unitB };
  return {
    locale,
    tokens: (n: number) => compactTokens(n, units, locale),
    usd: (n: number) => n.toLocaleString(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    count: (n: number) => Math.round(n).toLocaleString(locale),
    day: (key: string) => {
      const [y, m, d] = key.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString(locale, { day: "numeric", month: "short" });
    },
    duration: (ms: number) => {
      const s = Math.round(ms / 1000);
      if (s < 60) return t.durationSec.replace("{n}", String(s));
      const min = Math.round(s / 60);
      if (min < 60) return t.durationMin.replace("{n}", String(min));
      return t.durationHour.replace("{h}", String(Math.floor(min / 60))).replace("{m}", String(min % 60));
    },
  };
}

/** Bars that grow to their width once mounted, so a change of range animates them. */
export function useGrown(): boolean {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  return grown;
}
