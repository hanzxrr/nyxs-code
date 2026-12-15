import { isMergedPrLink } from "@/lib/prArchive";
import type { SessionSummary } from "@/lib/sessionStorage";
import type { SessionState } from "@/lib/sessionState";
import { workspaceName } from "@/lib/workspace";
import { DEFAULT_LANG, translationsNow } from "@/lib/i18nLocales";
import type { Translations } from "@/locales/types";

export type RecentsStatus = "active" | "archived" | "all";
export type RecentsActivity = "all" | "1d" | "3d" | "7d" | "30d";
export type RecentsSort = "recency" | "created" | "alphabetical";
export type RecentsGroupBy = "none" | "date" | "project" | "state" | "prStatus";

export interface RecentsFilter {
  status: RecentsStatus;
  project: string;
  activity: RecentsActivity;
  sort: RecentsSort;
  groupBy: RecentsGroupBy;
}

// Sessions are grouped under their project folder by default, so it's clear at a glance which
// project each one belongs to and where you're working.
export const DEFAULT_RECENTS_FILTER: RecentsFilter = {
  status: "active",
  project: "all",
  activity: "all",
  sort: "recency",
  groupBy: "project",
};

export function isRecentsFilterActive(f: RecentsFilter): boolean {
  return (
    f.status !== DEFAULT_RECENTS_FILTER.status ||
    f.project !== DEFAULT_RECENTS_FILTER.project ||
    f.activity !== DEFAULT_RECENTS_FILTER.activity ||
    f.sort !== DEFAULT_RECENTS_FILTER.sort ||
    f.groupBy !== DEFAULT_RECENTS_FILTER.groupBy
  );
}

const DAY = 24 * 60 * 60 * 1000;
function activityWindowMs(a: RecentsActivity): number {
  return a === "1d" ? DAY : a === "3d" ? 3 * DAY : a === "7d" ? 7 * DAY : a === "30d" ? 30 * DAY : Infinity;
}

export function recentsProjects(sessions: SessionSummary[]): string[] {
  const seen = new Set<string>();
  for (const s of sessions) if (s.workspace) seen.add(s.workspace);
  return [...seen].sort((a, b) => workspaceName(a).localeCompare(workspaceName(b)));
}

export interface RecentsGroup {
  key: string;
  label: string | null;
  items: SessionSummary[];
  /** The project folder, when grouped by project. */
  workspace?: string;
  /** The user's own groups, above the rest: their pinned sessions and their sections. */
  kind?: "pinned" | "section";
  sectionId?: string;
}

/** What the user marked: pinned sessions and their sections (see sessionMarks). */
export interface RecentsMarks {
  pinned: string[];
  sections: { id: string; name: string; ids: string[] }[];
}

/** The group names, in the app's language. */
export type RecentsGroupLabels = Translations["recentsGroups"];

function groupOf(
  s: SessionSummary,
  by: RecentsGroupBy,
  now: number,
  labels: RecentsGroupLabels,
  states?: Record<string, SessionState>,
): { key: string; label: string; order: number } {
  if (by === "project") {
    return s.workspace
      ? { key: s.workspace, label: workspaceName(s.workspace), order: 0 }
      : { key: "__none__", label: labels.noFolder, order: 1 };
  }
  if (by === "date") {
    const age = now - s.modifiedAt;
    if (age < DAY) return { key: "today", label: labels.today, order: 0 };
    if (age < 2 * DAY) return { key: "yesterday", label: labels.yesterday, order: 1 };
    if (age < 7 * DAY) return { key: "7d", label: labels.previous7Days, order: 2 };
    if (age < 30 * DAY) return { key: "30d", label: labels.previous30Days, order: 3 };
    return { key: "older", label: labels.older, order: 4 };
  }
  if (by === "state") {
    const st = states?.[s.id];
    if (st === "blocked") return { key: "blocked", label: labels.blocked, order: 0 };
    if (st === "review") return { key: "review", label: labels.review, order: 1 };
    if (st === "completed") return { key: "completed", label: labels.done, order: 3 };
    return { key: "active", label: labels.active, order: 2 };
  }
  // An archived session is "merged / closed" only when it had a PR; archived by hand without
  // one, it has none.
  if (s.archived) {
    return s.prs?.length || s.prBranch
      ? { key: "merged", label: labels.mergedClosed, order: 1 }
      : { key: "nopr", label: labels.noPr, order: 2 };
  }
  if (s.prs?.length || (s.prBranch && s.prPushed && !isMergedPrLink(s.prBranch))) return { key: "open", label: labels.openPr, order: 0 };
  return { key: "nopr", label: labels.noPr, order: 2 };
}

/** `projects` are the folders the user works in: grouped by project, each one shows even before
 *  it has a session (unless other filters narrow the list down). With `marks`, pinned sessions
 *  and then the user's sections come first, and their sessions leave the other groups. */
export function buildRecentsGroups(
  active: SessionSummary[],
  archived: SessionSummary[],
  filter: RecentsFilter,
  now: number,
  states?: Record<string, SessionState>,
  projects: string[] = [],
  labels: RecentsGroupLabels = translationsNow(DEFAULT_LANG).recentsGroups,
  marks?: RecentsMarks,
): RecentsGroup[] {
  const narrowed = filter.status !== "active" || filter.project !== "all" || filter.activity !== "all";
  const groups = buildGroups(active, archived, filter, now, states, projects, labels, marks, narrowed);
  if (!marks) return groups.rest;
  return [...groups.top, ...groups.rest];
}

/** The order of the groups' keys and of each one's sessions, to hold with `holdRecentsOrder`. */
export type RecentsOrder = { key: string; ids: string[] }[];

export const recentsOrder = (groups: RecentsGroup[]): RecentsOrder => groups.map((g) => ({ key: g.key, ids: g.items.map((s) => s.id) }));

/** The groups with the rows where they were in `held`, and what's new after them: a session that
 *  finishes a turn moves to the top, and the click meant for a row landed on another. */
export function holdRecentsOrder(groups: RecentsGroup[], held: RecentsOrder): RecentsGroup[] {
  const place = (ids: string[], id: string) => {
    const i = ids.indexOf(id);
    return i < 0 ? ids.length : i;
  };
  const keys = held.map((g) => g.key);
  return [...groups]
    .sort((a, b) => place(keys, a.key) - place(keys, b.key))
    .map((g) => {
      const ids = held.find((h) => h.key === g.key)?.ids;
      return ids ? { ...g, items: [...g.items].sort((a, b) => place(ids, a.id) - place(ids, b.id)) } : g;
    });
}

function buildGroups(
  active: SessionSummary[],
  archived: SessionSummary[],
  filter: RecentsFilter,
  now: number,
  states: Record<string, SessionState> | undefined,
  projects: string[],
  labels: RecentsGroupLabels,
  marks: RecentsMarks | undefined,
  narrowed: boolean,
): { top: RecentsGroup[]; rest: RecentsGroup[] } {
  let pool: SessionSummary[] =
    filter.status === "active" ? active : filter.status === "archived" ? archived : [...active, ...archived];

  if (filter.project !== "all") pool = pool.filter((s) => s.workspace === filter.project);

  const win = activityWindowMs(filter.activity);
  if (win !== Infinity) pool = pool.filter((s) => now - s.modifiedAt <= win);

  const all = [...pool].sort((a, b) => {
    switch (filter.sort) {
      case "alphabetical":
        return (a.title || "").localeCompare(b.title || "");
      case "created":
        return b.createdAt - a.createdAt;
      case "recency":
      default:
        return b.modifiedAt - a.modifiedAt;
    }
  });

  const top: RecentsGroup[] = [];
  let sorted = all;
  if (marks) {
    const pinned = new Set(marks.pinned);
    const sectionOf = new Map<string, string>();
    for (const s of marks.sections) for (const id of s.ids) sectionOf.set(id, s.id);
    const pinnedItems = all.filter((s) => pinned.has(s.id));
    if (pinnedItems.length) top.push({ key: "__pinned__", label: labels.pinned, items: pinnedItems, kind: "pinned" });
    for (const section of marks.sections) {
      const items = all.filter((s) => !pinned.has(s.id) && sectionOf.get(s.id) === section.id);
      // An empty section still shows while nothing narrows the list, so it can be filled or removed.
      if (items.length || !narrowed) top.push({ key: `section:${section.id}`, label: section.name, items, kind: "section", sectionId: section.id });
    }
    sorted = all.filter((s) => !pinned.has(s.id) && !sectionOf.has(s.id));
  }
  const done = (rest: RecentsGroup[]) => ({ top, rest });

  if (filter.groupBy === "none") {
    return done([{ key: "all", label: null, items: sorted }]);
  }

  if (filter.groupBy === "project") {
    const groups = new Map<string, RecentsGroup & { last: number }>();
    const add = (ws: string | undefined) => {
      const key = ws ?? "__none__";
      let g = groups.get(key);
      if (!g) {
        g = { key, label: ws ? workspaceName(ws) : labels.noFolder, items: [], workspace: ws, last: 0 };
        groups.set(key, g);
      }
      return g;
    };
    for (const s of sorted) {
      const g = add(s.workspace);
      g.items.push(s);
      g.last = Math.max(g.last, s.modifiedAt);
    }
    if (!narrowed) for (const ws of projects) add(ws);
    // Most recently used project first; folders without sessions at the end, by name.
    return done(
      [...groups.values()]
        .sort((a, b) => Number(!a.workspace) - Number(!b.workspace) || b.last - a.last || (a.label ?? "").localeCompare(b.label ?? ""))
        .map(({ last: _last, ...g }) => g),
    );
  }

  const groups = new Map<string, RecentsGroup & { order: number }>();
  for (const s of sorted) {
    const g = groupOf(s, filter.groupBy, now, labels, states);
    if (!groups.has(g.key)) groups.set(g.key, { key: g.key, label: g.label, items: [], order: g.order });
    groups.get(g.key)!.items.push(s);
  }
  return done([...groups.values()].sort((a, b) => a.order - b.order || (a.label ?? "").localeCompare(b.label ?? "")));
}
