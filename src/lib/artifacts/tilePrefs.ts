import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountScope";
import { ARTIFACT_TYPES, type ArtifactKind } from "./types";

// "Make something new" as the user arranged it: the tiles' order ("Move left/right") and the
// ones pinned to the sidebar, as Claude keeps them.

const ORDER_KEY = "nyxs.artifacts.tileOrder";
const PINNED_KEY = "nyxs.artifacts.pinnedTiles";

interface TilePrefs {
  order: ArtifactKind[];
  pinned: ArtifactKind[];
}

const isKind = (v: unknown): v is ArtifactKind => (ARTIFACT_TYPES as readonly unknown[]).includes(v);

function read(key: string): ArtifactKind[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(accountKey(key)) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isKind) : [];
  } catch {
    return [];
  }
}

function load(): TilePrefs {
  const saved = read(ORDER_KEY);
  // Kinds added later go after the ones the user ordered.
  const order = [...new Set([...saved, ...ARTIFACT_TYPES])];
  return { order, pinned: read(PINNED_KEY) };
}

let prefs: TilePrefs | null = null;
const listeners = new Set<() => void>();

function current(): TilePrefs {
  prefs ??= load();
  return prefs;
}

function set(next: TilePrefs): void {
  prefs = next;
  localStorage.setItem(accountKey(ORDER_KEY), JSON.stringify(next.order));
  localStorage.setItem(accountKey(PINNED_KEY), JSON.stringify(next.pinned));
  listeners.forEach((l) => l());
}

export function useTilePrefs(): TilePrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
  );
}

/** Moves a tile one place left (-1) or right (+1). */
export function moveTile(kind: ArtifactKind, by: -1 | 1): void {
  const order = [...current().order];
  const i = order.indexOf(kind);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  set({ ...current(), order });
}

export function toggleTilePin(kind: ArtifactKind): void {
  const pinned = current().pinned;
  set({ ...current(), pinned: pinned.includes(kind) ? pinned.filter((k) => k !== kind) : [...pinned, kind] });
}

export function resetTilePrefsForTests(): void {
  prefs = null;
}
