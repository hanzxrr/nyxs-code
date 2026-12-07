import { useSyncExternalStore } from "react";
import type { Clip, Composition, Timeline } from "./timelineSchema";

/** One clip shown with its effects on one side and without them on the other. */
export interface CompareState {
  clipId: string;
  /** Share of the viewer covered by the clip without effects. */
  split: number;
}

export const MIN_SPLIT = 0.25;
export const MAX_SPLIT = 0.75;
export const DEFAULT_SPLIT = 0.5;

export function clampSplit(split: number): number {
  if (!Number.isFinite(split)) return DEFAULT_SPLIT;
  return Math.round(Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, split)) * 100) / 100;
}

let compare: CompareState | null = null;
const listeners = new Set<() => void>();

export function getCompare(): CompareState | null {
  return compare;
}

/** The button, the curtain's drag and the agent's `compare` tool all set the state here, so the
 *  same clip and split give the same picture whichever one asked for it. */
export function setCompare(next: CompareState | null): void {
  const value = next ? { clipId: next.clipId, split: clampSplit(next.split) } : null;
  if (value?.clipId === compare?.clipId && value?.split === compare?.split) return;
  compare = value;
  for (const listener of listeners) listener();
}

export function subscribeCompare(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCompare(): CompareState | null {
  return useSyncExternalStore(subscribeCompare, getCompare, getCompare);
}

export function clipOf(comp: Composition | null, clipId: string): Clip | null {
  if (!comp) return null;
  for (const track of comp.tracks) {
    for (const clip of track.clips) if (clip.id === clipId) return clip;
  }
  return null;
}

/** The clip a comparison can show: exactly one selected, and it has effects. */
export function comparableClip(comp: Composition | null, selectedIds: readonly string[]): Clip | null {
  if (selectedIds.length !== 1) return null;
  const clip = clipOf(comp, selectedIds[0]);
  return clip && clip.effects && clip.effects.length > 0 ? clip : null;
}

/** The same document with that clip's effects taken out; null when the clip isn't there. */
export function withoutEffects(timeline: Timeline, compositionId: string, clipId: string): Timeline | null {
  let found = false;
  const compositions = timeline.compositions.map((comp) => {
    if (comp.id !== compositionId) return comp;
    return {
      ...comp,
      tracks: comp.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id !== clipId) return clip;
          found = true;
          const { effects: _effects, ...rest } = clip;
          return rest as Clip;
        }),
      })),
    };
  });
  return found ? { ...timeline, compositions } : null;
}
