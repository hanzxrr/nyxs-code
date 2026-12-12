import { accountKey } from "@/lib/accountScope";

// How wide the side panel is in each session. One width for the whole app made resizing it in one
// session resize it in all of them.

/** The width last chosen in any session: where one that has none of its own starts. */
const LAST_KEY = "nyxs.viewsWidth";
const BY_CHAT_KEY = "nyxs.viewsWidthByChat";
/** Sessions whose width is kept, those resized or first opened longest ago going first. */
const MAX_CHATS = 300;

type Entry = [chatId: string, width: number];

const isWidth = (w: unknown): w is number => typeof w === "number" && Number.isFinite(w) && w > 0;

function loadEntries(): Entry[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(accountKey(BY_CHAT_KEY)) ?? "[]");
    return Array.isArray(saved) ? saved.filter((e): e is Entry => Array.isArray(e) && typeof e[0] === "string" && isWidth(e[1])) : [];
  } catch {
    return [];
  }
}

function saveEntry(chatId: string, width: number): void {
  const entries = loadEntries().filter(([id]) => id !== chatId);
  entries.push([chatId, width]);
  try { localStorage.setItem(accountKey(BY_CHAT_KEY), JSON.stringify(entries.slice(-MAX_CHATS))); } catch { /* storage unavailable */ }
}

const ownWidth = (chatId: string) => loadEntries().find(([id]) => id === chatId)?.[1];

/** The panel's width in a session, or the last one chosen when it has none (a new session too). */
export function loadViewsWidth(chatId: string | undefined, fallback: number): number {
  const own = chatId ? ownWidth(chatId) : undefined;
  if (own !== undefined) return own;
  const last = Number(localStorage.getItem(accountKey(LAST_KEY)));
  return isWidth(last) ? last : fallback;
}

/** The session showed its panel: the width it came up with is its own from now on, so resizing
 *  another session's doesn't change it. */
export function keepViewsWidth(chatId: string, fallback: number): void {
  if (ownWidth(chatId) === undefined) saveEntry(chatId, loadViewsWidth(chatId, fallback));
}

/** The user resized the panel. In a session not created yet only the last width is kept: it is
 *  the one the session starts with once its first message creates it. */
export function saveViewsWidth(chatId: string | undefined, width: number): void {
  try { localStorage.setItem(accountKey(LAST_KEY), String(width)); } catch { /* storage unavailable */ }
  if (chatId) saveEntry(chatId, width);
}
