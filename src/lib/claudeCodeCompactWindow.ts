/** The context size a Claude Code chat compacts at, in tokens, or "auto" for the one Claude Code
 *  tunes for the model. */
export type CompactWindow = number | "auto";

/** The sizes the context panel and Settings offer. Claude Code caps them at the model's own. */
export const COMPACT_WINDOWS: readonly number[] = [1_000_000, 500_000, 400_000, 300_000];

/** The sizes Claude Code takes (`autoCompactWindow`). */
const MIN_WINDOW = 100_000;
const MAX_WINDOW = 1_000_000;

/** The size the user chose; null when they never did, and Claude Code's own settings decide.
 *  `claudeCodeFullContext` is the switch this choice replaced: the model's whole window. */
export function claudeCodeCompactWindow(settings: unknown): CompactWindow | null {
  const s = settings as { claudeCodeCompactWindow?: unknown; claudeCodeFullContext?: unknown } | null | undefined;
  const chosen = s?.claudeCodeCompactWindow;
  if (chosen === "auto") return chosen;
  if (typeof chosen === "number" && Number.isInteger(chosen) && chosen >= MIN_WINDOW && chosen <= MAX_WINDOW) return chosen;
  return s?.claudeCodeFullContext === true ? MAX_WINDOW : null;
}

/** Where a Claude Code process's `config` (claudeCode.ts) keeps the size it compacts at. Here, in
 *  a module with no imports, because claudeCode.ts reads it while loading and an import cycle
 *  through claudeCodeProcesses.ts reached it before that module had run. */
export const COMPACT_WINDOW_FIELD = 13;
