import { accountKey } from "@/lib/accountScope";
import { claudePlanRefusal } from "@/lib/claudeCode";
import { sessionBridge } from "@/lib/sessionBridge";

// "Continue at HH:MM" when Claude Code's plan turns requests away (the 5-hour limit, as Claude
// Desktop's LimitAutoResumeEngine). The user ticks it per session; when the limit resets, each
// ticked session gets a turn that carries on its task. Kept in localStorage so a restart before
// the reset doesn't lose it.

const KEY = "nyxs.limitResume.v1";
/** How long after the reset the turn goes: the window may free up a few seconds late. */
export const RESUME_DELAY_MS = 60_000;
/** A reset longer ago than this (the app was closed through it) no longer resumes on its own:
 *  the user is likely back and deciding for themselves. */
export const STALE_MS = 30 * 60_000;
/** Only a refusal that frees up within this long offers to continue (the 5-hour window, not a
 *  weekly one days away). */
export const OFFER_WITHIN_MS = 6 * 60 * 60_000;
/** While the app's sessions aren't ready yet (just started), the turn tries again this often. */
const RETRY_MS = 5_000;

export const LIMIT_RESUME_PROMPT =
  "Your plan's usage limit stopped your previous turn; the limit has reset now. Continue the task from where you left off. If you are unsure what was already done, check the current state first; don't redo finished work.";

let armed: Record<string, number> | null = null;
/** The account the list in memory belongs to: another account reads its own. */
let armedKey = "";
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function load(): Record<string, number> {
  if (armed && armedKey === accountKey(KEY)) return armed;
  armedKey = accountKey(KEY);
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey(KEY)) || "{}") as unknown;
    armed = {};
    if (raw && typeof raw === "object") {
      for (const [id, at] of Object.entries(raw as Record<string, unknown>)) if (typeof at === "number") armed[id] = at;
    }
  } catch {
    armed = {};
  }
  return armed;
}

function save(next: Record<string, number>): void {
  armed = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(accountKey(KEY), JSON.stringify(next));
    else localStorage.removeItem(accountKey(KEY));
  } catch {
    /* storage full: it still fires while the app stays open */
  }
  for (const l of listeners) l();
  schedule();
}

/** Whether the session continues by itself when the limit resets, and at what time (ms). */
export function limitResumeAt(chatId: string | undefined): number | null {
  return chatId ? load()[chatId] ?? null : null;
}

/** Ticks or unticks "Continue at …" for the session. */
export function setLimitResume(chatId: string, until: number | null): void {
  const next = { ...load() };
  if (until == null) delete next[chatId];
  else next[chatId] = until;
  save(next);
}

export function onLimitResumeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The sessions whose reset has come, and those that are too old to run any more. */
export function dueResumes(entries: Record<string, number>, now: number): { due: string[]; stale: string[] } {
  const due: string[] = [];
  const stale: string[] = [];
  for (const [id, until] of Object.entries(entries)) {
    if (now - until > STALE_MS) stale.push(id);
    else if (now >= until + RESUME_DELAY_MS) due.push(id);
  }
  return { due, stale };
}

async function fire(): Promise<void> {
  timer = null;
  const entries = load();
  const { due, stale } = dueResumes(entries, Date.now());
  if (!due.length && !stale.length) return schedule();
  // The plan turned a request away again meanwhile: wait for that reset instead.
  const refusal = claudePlanRefusal();
  if (refusal && due.length) {
    const next = { ...entries };
    for (const id of due) next[id] = refusal.until;
    for (const id of stale) delete next[id];
    return save(next);
  }
  const bridge = sessionBridge();
  if (!bridge && due.length) {
    timer = setTimeout(() => void fire(), RETRY_MS);
    return;
  }
  const next = { ...entries };
  for (const id of [...due, ...stale]) delete next[id];
  save(next);
  for (const id of due) {
    await bridge!
      .send(undefined, id, LIMIT_RESUME_PROMPT, { message: { content: LIMIT_RESUME_PROMPT, notice: { kind: "limit", items: [] } } })
      .catch(() => undefined);
  }
}

/** Sets the timer for the next session to continue. */
function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const times = Object.values(load());
  if (!times.length || typeof window === "undefined") return;
  const wait = Math.max(0, Math.min(...times) + RESUME_DELAY_MS - Date.now());
  // setTimeout can't wait longer than ~24 days; a refusal never lasts that long.
  timer = setTimeout(() => void fire(), Math.min(wait, 2 ** 31 - 1));
}

let started = false;

/** Picks up what an earlier run left ticked, once. */
export function startLimitAutoResume(): void {
  if (started) return;
  started = true;
  schedule();
}
