import { accountKey } from "@/lib/accountScope";
import type { ThreadEntry } from "./projectDirectory";
import { THREAD_GROUPS, type ThreadGroup } from "./threadStatus";

/** How the project panel lists its threads, as Claude's filter menu: group by, sort by, and
 *  whether rows show their mascot (Claude's "Thumbnails"). The same for every project. */
export type ThreadGroupBy = "none" | "status" | "date";
export type ThreadSortBy = "activity" | "name" | "created";
export interface ThreadPanelPrefs {
  groupBy: ThreadGroupBy;
  sortBy: ThreadSortBy;
  mascots: boolean;
}

export const DEFAULT_THREAD_PREFS: ThreadPanelPrefs = { groupBy: "status", sortBy: "activity", mascots: true };
const GROUP_BYS: readonly ThreadGroupBy[] = ["none", "status", "date"];
const SORT_BYS: readonly ThreadSortBy[] = ["activity", "name", "created"];

const PREFS_KEY = "nyxs.projectPanel.threads.v1";
const COLLAPSED_KEY = "nyxs.projectPanel.collapsed.v1";
const WIDE_KEY = "nyxs.projectPanel.wide.v1";
const VIEWS_KEY = "nyxs.projectPanel.views.v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(accountKey(key));
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(accountKey(key), JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the choice holds until the app closes.
  }
}

export function loadThreadPrefs(): ThreadPanelPrefs {
  const raw = read<Partial<ThreadPanelPrefs> | null>(PREFS_KEY, null);
  if (!raw || typeof raw !== "object") return DEFAULT_THREAD_PREFS;
  return {
    groupBy: GROUP_BYS.includes(raw.groupBy as ThreadGroupBy) ? (raw.groupBy as ThreadGroupBy) : DEFAULT_THREAD_PREFS.groupBy,
    sortBy: SORT_BYS.includes(raw.sortBy as ThreadSortBy) ? (raw.sortBy as ThreadSortBy) : DEFAULT_THREAD_PREFS.sortBy,
    mascots: typeof raw.mascots === "boolean" ? raw.mascots : DEFAULT_THREAD_PREFS.mascots,
  };
}

export const saveThreadPrefs = (p: ThreadPanelPrefs) => write(PREFS_KEY, p);

export const isDefaultThreadPrefs = (p: ThreadPanelPrefs) =>
  p.groupBy === DEFAULT_THREAD_PREFS.groupBy && p.sortBy === DEFAULT_THREAD_PREFS.sortBy && p.mascots === DEFAULT_THREAD_PREFS.mascots;

/** The groups the user folded, by their key ("pinned", "review", "today"…). */
export function loadCollapsed(): string[] {
  const raw = read<unknown>(COLLAPSED_KEY, []);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

export const saveCollapsed = (keys: string[]) => write(COLLAPSED_KEY, keys);

export const loadWide = () => read<unknown>(WIDE_KEY, false) === true;
export const saveWide = (wide: boolean) => write(WIDE_KEY, wide);

const WIDTH_KEY = "nyxs.projectPanel.width.v1";
/** About a third of a laptop's window, as Claude's panel opens. */
export const PANEL_DEFAULT_WIDTH = 440;
export const PANEL_MIN_WIDTH = 320;
/** Dragged wider than this leaves too little for the conversation. */
export const panelMaxWidth = () => Math.max(PANEL_MIN_WIDTH, Math.min(960, Math.round((typeof window === "undefined" ? 1280 : window.innerWidth) * 0.6)));
export const clampPanelWidth = (w: number) => Math.round(Math.min(panelMaxWidth(), Math.max(PANEL_MIN_WIDTH, w)));
export const loadPanelWidth = () => {
  const w = read<unknown>(WIDTH_KEY, PANEL_DEFAULT_WIDTH);
  return typeof w === "number" && Number.isFinite(w) ? clampPanelWidth(w) : PANEL_DEFAULT_WIDTH;
};
export const savePanelWidth = (w: number) => write(WIDTH_KEY, clampPanelWidth(w));

/** The tabs added with "+" to a project's panel (only Scheduled tasks for now). */
export type PanelView = "scheduled";

export function loadPanelViews(projectId: string): PanelView[] {
  const raw = read<unknown>(`${VIEWS_KEY}.${projectId}`, []);
  return Array.isArray(raw) && raw.includes("scheduled") ? ["scheduled"] : [];
}

export const savePanelViews = (projectId: string, views: PanelView[]) => write(`${VIEWS_KEY}.${projectId}`, views);

/** The date groups, as Claude's recents: today, yesterday, the last 7 and 30 days, older. */
export type DateBucket = "today" | "yesterday" | "thisWeek" | "thisMonth" | "older";
export const DATE_BUCKETS: readonly DateBucket[] = ["today", "yesterday", "thisWeek", "thisMonth", "older"];

export function dateBucket(ms: number, now: number): DateBucket {
  const n = new Date(now);
  // Midnights from the calendar, not now minus 24 h: a day with a DST change isn't 24 h long.
  const start = (back: number) => new Date(n.getFullYear(), n.getMonth(), n.getDate() - back).getTime();
  if (ms >= start(0)) return "today";
  if (ms >= start(1)) return "yesterday";
  if (ms >= start(6)) return "thisWeek";
  if (ms >= start(29)) return "thisMonth";
  return "older";
}

export function sortThreads(threads: ThreadEntry[], sortBy: ThreadSortBy, locale?: string): ThreadEntry[] {
  const out = [...threads];
  if (sortBy === "name") out.sort((a, b) => a.title.localeCompare(b.title, locale, { sensitivity: "base" }));
  else if (sortBy === "created") out.sort((a, b) => (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt));
  else out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

export type ThreadSectionKey = "pinned" | "all" | ThreadGroup | DateBucket;
export interface ThreadSection {
  key: ThreadSectionKey;
  threads: ThreadEntry[];
}

/** The panel's list: the pinned threads first, then the rest grouped by status, by date or not at
 *  all ("all", shown without a heading), each sorted; only titles matching `query`. */
export function threadSections(
  threads: ThreadEntry[],
  { prefs, pinned, query, now, locale }: { prefs: ThreadPanelPrefs; pinned: readonly string[]; query: string; now: number; locale?: string },
): ThreadSection[] {
  const q = query.trim().toLowerCase();
  const shown = sortThreads(q ? threads.filter((x) => x.title.toLowerCase().includes(q)) : threads, prefs.sortBy, locale);
  const pins = shown.filter((x) => pinned.includes(x.id));
  const rest = shown.filter((x) => !pinned.includes(x.id));
  const sections: ThreadSection[] = pins.length ? [{ key: "pinned", threads: pins }] : [];
  if (prefs.groupBy === "status") {
    for (const g of THREAD_GROUPS) sections.push({ key: g, threads: rest.filter((x) => x.group === g) });
  } else if (prefs.groupBy === "date") {
    for (const b of DATE_BUCKETS) sections.push({ key: b, threads: rest.filter((x) => dateBucket(x.updatedAt, now) === b) });
  } else {
    sections.push({ key: "all", threads: rest });
  }
  return sections.filter((s) => s.threads.length);
}

/** The reminder's quick picks: the same time of day, 1, 3 or 7 days from now. */
export type ReminderPreset = "tomorrow" | "in3Days" | "nextWeek";
export const REMINDER_PRESETS: readonly ReminderPreset[] = ["tomorrow", "in3Days", "nextWeek"];

export function reminderTime(preset: ReminderPreset, now: number): number {
  const d = new Date(now);
  d.setDate(d.getDate() + (preset === "tomorrow" ? 1 : preset === "in3Days" ? 3 : 7));
  return d.getTime();
}

/** A short day and time for a reminder: "sáb, 23:21". */
export const reminderLabel = (ms: number, locale?: string) => new Date(ms).toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit" });
/** The reminder's date on its row's bell: "23 dic, 23:21". */
export const reminderDate = (ms: number, locale?: string) => new Date(ms).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export type ThreadAction = "unread" | "rename" | "pin" | "resolve" | "settings" | "feedback" | "delete";
/** The letters that run a thread's actions while its menu is open, as in Claude's. */
export const THREAD_KEYS: Partial<Record<ThreadAction, string>> = { unread: "U", rename: "R", pin: "P", delete: "D" };

/** A time as `<input type="datetime-local">` takes it: local, to the minute. */
export function localInputValue(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
