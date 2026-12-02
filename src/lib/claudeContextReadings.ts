import { useSyncExternalStore } from "react";
import { accountKey } from "./accountScope";
import type { ContextBreakdown } from "./claudeCodeUsage";

/** A chat's context as Claude Code last measured it. */
export interface ContextReading {
  used: number;
  max: number;
  /** The chat's own token count when it was measured: once it changes, `used` is old. */
  stamp: number;
}

// Claude Code decides the window per session, not only per model (the same model can get 400k
// in one chat and 1M in another), so a reading never stands for another chat.
const readings = new Map<string, ContextReading>();
const listeners = new Set<() => void>();

const keyOf = (session: string, model: string) => `${session}|${model}`;

/** The window each model was last seen compacting at, across reloads. */
const REAL_WINDOWS_KEY = "nyxs.claudeCodeRealWindows.v1";
let realWindows: { key: string; value: Record<string, number> } | null = null;

function readRealWindows(): Record<string, number> {
  const key = accountKey(REAL_WINDOWS_KEY);
  if (realWindows?.key !== key) realWindows = { key, value: readStored(key) };
  return realWindows.value;
}

function rememberRealWindow(model: string, max: number): void {
  const value = { ...readRealWindows(), [model]: max };
  const key = accountKey(REAL_WINDOWS_KEY);
  realWindows = { key, value };
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full: seen again at the next reply */ }
}

/** What readings and windows are kept under: with the model's whole window in use they are other ones. */
export function contextModelKey(model: string, fullContext: boolean): string {
  return fullContext ? `${model}|full` : model;
}

/** The measurement with the window the chat really compacts at: one taken before the model
 *  answered (a new chat, a closed one) only knows the model's own size, so it takes the last
 *  one seen for the chat, else for the model. */
export function withRealWindow<T extends ContextBreakdown | null>(
  measured: T,
  session: string | undefined,
  model: string,
  fullContext = false,
): T {
  if (!measured?.maxTokens || !measured.windowPending) return measured;
  const key = contextModelKey(model, fullContext);
  const known = (session && readings.get(keyOf(session, key))?.max) || readRealWindows()[key];
  // Its process may still hold the smaller window, until its next message.
  if (fullContext) return { ...measured, maxTokens: known || Math.max(measured.maxTokens, readClaudeWindows()[model] ?? 0) };
  return known && known < measured.maxTokens ? { ...measured, maxTokens: known } : measured;
}

/** Keeps a chat's measurement; pass it through `withRealWindow` first. */
export function rememberContextReading(session: string, model: string, measured: ContextBreakdown | null, stamp: number): void {
  if (!measured?.maxTokens) return;
  const key = keyOf(session, model);
  const prev = readings.get(key);
  const newWindow = !measured.windowPending && readRealWindows()[model] !== measured.maxTokens;
  if (newWindow) rememberRealWindow(model, measured.maxTokens);
  const same = prev && prev.used === measured.totalTokens && prev.max === measured.maxTokens && prev.stamp === stamp;
  if (same && !newWindow) return;
  if (!same) readings.set(key, { used: measured.totalTokens, max: measured.maxTokens, stamp });
  for (const listener of listeners) listener();
}

/** The window a chat of this model that hasn't been measured shows. */
export function useRealWindow(model: string): number | undefined {
  return useSyncExternalStore(subscribe, () => readRealWindows()[model]);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useContextReading(session: string | undefined, model: string): ContextReading | undefined {
  const key = session ? keyOf(session, model) : "";
  return useSyncExternalStore(subscribe, () => readings.get(key));
}

/** What the ring shows: the reading's count while the chat hasn't moved on from it. */
export function contextUsedOf(reading: ContextReading | undefined, contextUsed: number): number {
  return reading && reading.used > 0 && reading.stamp === contextUsed ? reading.used : contextUsed;
}

/** The window a new chat of each model got, so it survives a reload. Only a stand-in for a
 *  chat that hasn't been measured yet. */
const CLAUDE_WINDOWS_KEY = "nyxs.claudeCodeWindows.v1";

function readStored(key: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

export function readClaudeWindows(): Record<string, number> {
  return readStored(accountKey(CLAUDE_WINDOWS_KEY));
}

export function saveClaudeWindows(windows: Record<string, number>): void {
  try { localStorage.setItem(accountKey(CLAUDE_WINDOWS_KEY), JSON.stringify(windows)); } catch { /* storage full: re-measured next time */ }
}
