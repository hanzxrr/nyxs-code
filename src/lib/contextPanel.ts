import type { ContextBreakdown, ContextCategory } from "./claudeCodeUsage";
import { contextCategoryId } from "./claudeCodeUsage";
import type { CompactWindow } from "./claudeCodeCompactWindow";
import { getLanguage, type Translations } from "./i18n";

// What the context panel lists (ContextMeter.tsx), apart from how it draws it.

/** A token count as the user's language shortens it: "73.1K", "73,1 mil", "7.3万". */
export function formatTokens(tokens: number): string {
  return new Intl.NumberFormat(getLanguage(), { notation: "compact", maximumFractionDigits: 1 }).format(tokens);
}

export const categoryId = (category: ContextCategory): string => category.id ?? contextCategoryId(category.name);

/** A slice's color: one of the chart's four, or a gray. */
export type SliceColor = "1" | "2" | "3" | "4" | "5" | "6" | "other" | "muted" | "free";

export interface ContextRow {
  category: ContextCategory;
  color: SliceColor;
}

const MOST_COLORS = 6;

/** The breakdown's rows, the largest first. With more than fits in a small legend (six, the
 *  buffer included), only the four largest keep a color of their own. */
export function contextRows(details: ContextBreakdown): { used: ContextRow[]; buffer: ContextRow[]; deferred: ContextRow[] } {
  const of = (kind: string) => details.categories.filter((c) => c.kind === kind && c.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  const used = of("used");
  const buffer = of("buffer");
  const room = buffer.length ? MOST_COLORS - 1 : MOST_COLORS;
  const colored = used.length > room ? room - 1 : used.length;
  return {
    used: used.map((category, i) => ({ category, color: i < colored ? (String(i + 1) as SliceColor) : "other" })),
    buffer: buffer.map((category) => ({ category, color: "muted" })),
    deferred: of("deferred").map((category) => ({ category, color: "muted" })),
  };
}

const SECTION_ORDER = ["mcp-tools", "memory-files", "custom-agents", "skills", "mcp-tools-deferred", "system-prompt", "system-tools", "system-tools-deferred"];

/** The slices that open into their tools or files. Claude Code measures its own tools as one
 *  slice, so a split of those that Nyxs would only guess isn't listed. */
export function contextSections(details: ContextBreakdown): ContextCategory[] {
  const place = (c: ContextCategory) => {
    const i = SECTION_ORDER.indexOf(categoryId(c));
    return i < 0 ? SECTION_ORDER.length : i;
  };
  return details.categories
    .filter((c) => c.children?.length && !(c.childrenEstimated && categoryId(c).startsWith("system-tools")))
    .sort((a, b) => place(a) - place(b));
}

/** Models at or under this size have nothing to choose: every size on offer is larger. */
const SMALL_WINDOW = 200_000;

/** The size shown as picked, or null when there's no choice to offer: another provider, a small
 *  model, auto-compaction off, or a size fixed by an environment variable. */
export function pickedCompactWindow(details: ContextBreakdown | null, chosen: CompactWindow | null): CompactWindow | null {
  if (!details?.compactSource || details.compactEnabled === false) return null;
  if (details.compactSource === "env" || details.compactSource === "unknown-model") return null;
  if (details.maxTokens <= SMALL_WINDOW) return null;
  if (chosen !== null) return chosen;
  return details.compactSource === "settings" ? details.maxTokens : "auto";
}

/** Compaction starts some 33k tokens before the size; with less than this left, it would run at once. */
const COMPACTS_WITHIN = 50_000;

/** The sizes to pick from, the largest first, after "auto". One the chat has already outgrown can't be picked. */
export function compactWindowOptions({ windows, current, used, autoWindow, t }: {
  windows: readonly number[];
  current: CompactWindow | null;
  used: number;
  autoWindow?: number;
  t: Translations["chatInput"];
}): { id: string; label: string; disabledNote?: string }[] {
  const sizes = [...new Set(typeof current === "number" ? [...windows, current] : windows)].sort((a, b) => b - a);
  const note = (tokens: number | undefined) => (tokens !== undefined && tokens - COMPACTS_WITHIN <= used ? { disabledNote: t.ctxCompactNow } : {});
  return [
    {
      id: "auto",
      label: autoWindow ? t.ctxCompactAutoSized.replace("{tokens}", formatTokens(autoWindow)) : t.ctxCompactAuto,
      ...(current === "auto" ? {} : note(autoWindow)),
    },
    ...sizes.map((size) => ({ id: String(size), label: formatTokens(size), ...(size === current ? {} : note(size)) })),
  ];
}

/** The settings change that picks an option of `compactWindowOptions`. */
export function compactWindowUpdate(id: string): { claudeCodeCompactWindow: CompactWindow } {
  return { claudeCodeCompactWindow: id === "auto" ? "auto" : Number(id) };
}
