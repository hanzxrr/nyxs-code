import type { Artifact, ArtifactType } from "./types";

// The Artifacts page's tabs, filters and order, as Claude's Filter menu has them: Sort by, Owner,
// Type, Date opened, Sharing and Pinned.

export type ArtifactsTab = "all" | "mine" | "shared";
export type ArtifactSort = "opened" | "edited";
export type OpenedWithin = "any" | "today" | "yesterday" | "7d" | "30d";
export type SharingFilter = "any" | "onlyYou" | "shared";
export type OwnerFilter = "you" | "others";

export interface ArtifactFilters {
  sort: ArtifactSort;
  owners: OwnerFilter[];
  types: ArtifactType[];
  opened: OpenedWithin;
  sharing: SharingFilter;
  pinned: boolean;
}

export const DEFAULT_FILTERS: ArtifactFilters = { sort: "opened", owners: [], types: [], opened: "any", sharing: "any", pinned: false };

/** How many filters are on (the sort isn't one). */
export function activeFilterCount(f: ArtifactFilters): number {
  return (f.owners.length ? 1 : 0) + (f.types.length ? 1 : 0) + (f.opened !== "any" ? 1 : 0) + (f.sharing !== "any" ? 1 : 0) + (f.pinned ? 1 : 0);
}

const DAY = 86_400_000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function openedMatches(at: number, within: OpenedWithin, now: number): boolean {
  if (within === "any") return true;
  const today = startOfDay(now);
  if (within === "today") return at >= today;
  if (within === "yesterday") return at >= today - DAY && at < today;
  return at >= now - (within === "7d" ? 7 : 30) * DAY;
}

/** Every artifact here is the user's own and unshared: Nyxs has no sharing between people yet,
 *  so "Shared with you", "Other people" and "Shared" keep nothing. */
export function filterArtifacts(list: Artifact[], tab: ArtifactsTab, f: ArtifactFilters, query: string, now = Date.now()): Artifact[] {
  if (tab === "shared") return [];
  const q = query.trim().toLowerCase();
  const out = list.filter((a) => {
    if (f.owners.length && !f.owners.includes("you")) return false;
    if (f.sharing === "shared") return false;
    if (f.types.length && !f.types.includes(a.type)) return false;
    if (f.pinned && !a.pinned) return false;
    if (!openedMatches(a.openedAt, f.opened, now)) return false;
    return !q || `${a.name} ${a.description ?? ""}`.toLowerCase().includes(q);
  });
  const key = (a: Artifact) => (f.sort === "edited" ? a.updatedAt : a.openedAt);
  return out.sort((a, b) => key(b) - key(a));
}

/** How many artifacts of each type there are, for the Type submenu. */
export function countByType(list: Artifact[]): Record<ArtifactType, number> {
  const out: Record<ArtifactType, number> = { document: 0, slides: 0, sheet: 0, design: 0, data: 0, whiteboard: 0, other: 0 };
  for (const a of list) out[a.type] += 1;
  return out;
}
