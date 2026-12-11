import { useSyncExternalStore } from "react";
import { loadReloadState, saveReloadState } from "@/lib/reloadState";

/** The visual the chat moved to the side panel ("Show in another panel"), if any. */
export interface PanelVisual {
  id: string;
  src: string;
  title: string;
  /** It's one of the user's artifacts (src/lib/artifacts): the panel shows it with the
   *  artifact's own header (versions, share, rename). */
  artifactId?: string;
  /** The artifact's version shown (an older one while looking through its history). */
  artifactVersion?: number;
}

/** The same visual with the canvas's tools in the page (see CANVAS_SUFFIX in agent/mockup.rs). */
export function canvasSrc(src: string): string {
  return `${src}/canvas`;
}

// Each chat has its own visual, as it has its own views (useChatViews): one kept for the whole
// app put the artifact a chat had just made in another chat's panel when the user went back to
// it. A chat not created yet keeps it under DRAFT until its first message makes it.
// Kept across a reload of the page, as the panel's views are: the panel comes back showing it,
// not as an empty frame.
const DRAFT = "__draft__";
const RELOAD_KEY = "panelVisuals";
let byChat: Record<string, PanelVisual> = loadReloadState<Record<string, PanelVisual>>(RELOAD_KEY) ?? {};
let activeKey = DRAFT;
const listeners = new Set<() => void>();

const keyOf = (chat: string | null | undefined): string => (chat === undefined ? activeKey : chat ?? DRAFT);

function commit(next: Record<string, PanelVisual>): void {
  byChat = next;
  saveReloadState(RELOAD_KEY, Object.keys(next).length ? next : null);
  for (const l of [...listeners]) l();
}

/**
 * Shows `next` in a chat's panel (null closes it): the chat on screen by default, `null` for the
 * new chat not created yet.
 */
export function setPanelVisual(next: PanelVisual | null, chat?: string | null): void {
  const key = keyOf(chat);
  const cur = byChat[key];
  if (cur?.id === next?.id && cur?.src === next?.src) return;
  const rest = { ...byChat };
  if (next) rest[key] = next;
  else delete rest[key];
  commit(rest);
}

/** The chat on screen (null: a new one), whose visual the panel shows. Set by useChatViews. */
export function setPanelVisualChat(chat: string | null): void {
  const key = chat ?? DRAFT;
  if (key === activeKey) return;
  const changed = byChat[key] !== byChat[activeKey];
  activeKey = key;
  if (changed) for (const l of [...listeners]) l();
}

/** The new chat's visual passes to the chat its first message made. */
export function claimDraftPanelVisual(chat: string): void {
  const draft = byChat[DRAFT];
  if (!draft) return;
  const rest = { ...byChat, [chat]: draft };
  delete rest[DRAFT];
  commit(rest);
}

/** Forgets a chat's visual (the chat was deleted; null: the new chat was left). */
export function dropPanelVisual(chat: string | null): void {
  const key = chat ?? DRAFT;
  if (!byChat[key]) return;
  const rest = { ...byChat };
  delete rest[key];
  commit(rest);
}

/** Closes the visual in every chat whose panel shows one that `match`es (a deleted artifact). */
export function closePanelVisuals(match: (v: PanelVisual) => boolean): void {
  const rest = Object.fromEntries(Object.entries(byChat).filter(([, v]) => !match(v)));
  if (Object.keys(rest).length !== Object.keys(byChat).length) commit(rest);
}

/** The visual in the panel of the chat on screen now, outside React (a message being sent). */
export const panelVisualNow = (): PanelVisual | null => byChat[activeKey] ?? null;

/** The visual in a chat's panel (null: the new chat), outside React. */
export const panelVisualOf = (chat: string | null): PanelVisual | null => byChat[keyOf(chat)] ?? null;

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The visual in the panel of the chat on screen. */
export function usePanelVisual(): PanelVisual | null {
  return useSyncExternalStore(subscribe, () => byChat[activeKey] ?? null);
}

/** The visual in a given chat's panel (null: the new chat), in step with that chat's views even
 *  in the render where the chat on screen changes. */
export function useChatPanelVisual(chat: string | null): PanelVisual | null {
  return useSyncExternalStore(subscribe, () => byChat[chat ?? DRAFT] ?? null);
}
