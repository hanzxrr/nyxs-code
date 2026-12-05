/** Whether Claude Code's chats use the model's whole window before they compact (Settings >
 *  Claude Code). Off, Claude Code decides: on some accounts it compacts a 1M model at 400k. */
export function claudeCodeFullContext(settings: unknown): boolean {
  return (settings as { claudeCodeFullContext?: unknown } | null)?.claudeCodeFullContext === true;
}

/** Claude Code caps it at the model's own window, so it's right for smaller models too. */
export const FULL_CONTEXT_TOKENS = 1_000_000;

/** Where a Claude Code process's `config` (claudeCode.ts) keeps whether it uses the model's whole
 *  window. Here, in a module with no imports, because claudeCode.ts reads it while loading and an
 *  import cycle through claudeCodeProcesses.ts reached it before that module had run. */
export const FULL_CONTEXT_FIELD = 13;
