import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountScope";

// Claude Code's Ultracode: standing dynamic-workflow orchestration for the session, at any effort
// (the CLI's `ultracode` settings key). Nyxs keeps the user's choice here, passes it to each Claude
// Code process (claudeCode.ts) and offers the switch only where the CLI says it can take effect.

const KEY = "nyxs.ultracode.v1";
const listeners = new Set<() => void>();
let on: boolean | null = null;
/** What each model's Claude Code answered to `get_settings`: whether Ultracode can be on. */
const available = new Map<string, boolean>();
let availableSnapshot = new Map<string, boolean>();

function emit(): void {
  for (const l of [...listeners]) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the user turned Ultracode on. */
export function ultracodeOn(): boolean {
  if (on === null) {
    try {
      on = localStorage.getItem(accountKey(KEY)) === "1";
    } catch {
      on = false;
    }
  }
  return on;
}

export function setUltracode(next: boolean): void {
  if (next === ultracodeOn()) return;
  on = next;
  try {
    localStorage.setItem(accountKey(KEY), next ? "1" : "0");
  } catch {
    /* storage full: it holds until the app closes */
  }
  emit();
}

/** Whether Ultracode can take effect with this Claude Code model: unknown until a process started
 *  with it on answered, which the switch takes as yes (the CLI ignores the setting where it can't
 *  apply). */
export function ultracodeAvailableFor(apiModel: string): boolean {
  return available.get(apiModel) !== false;
}

/** A process's `get_settings` answer: `applied.ultracodeAvailable`, when it says. */
export function noteUltracodeAvailable(apiModel: string, response: unknown): void {
  const applied = ((response ?? {}) as { response?: { applied?: { ultracodeAvailable?: unknown } } }).response?.applied;
  if (typeof applied?.ultracodeAvailable !== "boolean" || available.get(apiModel) === applied.ultracodeAvailable) return;
  available.set(apiModel, applied.ultracodeAvailable);
  availableSnapshot = new Map(available);
  emit();
}

/** Ultracode as the composer shows it: whether it's on, and whether this model offers it. */
export function useUltracode(apiModel: string | null): { on: boolean; available: boolean } {
  const isOn = useSyncExternalStore(subscribe, ultracodeOn);
  const map = useSyncExternalStore(subscribe, () => availableSnapshot);
  return { on: isOn, available: !!apiModel && map.get(apiModel) !== false };
}
