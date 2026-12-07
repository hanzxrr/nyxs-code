import { useEffect } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { AudioClip, Clip, VideoClip } from "./timelineSchema";
import { useTimeline } from "./timelineStore";
import { pannedAudio } from "./videoApi";

/** The panned WAVs made for a project, by asset id and pan ("-0.35"), as URLs the engine plays. */
export type PanSources = Record<string, Record<string, string>>;

const maps = new Map<string, PanSources>();
const listeners = new Set<() => void>();

/** Called whenever a WAV is ready, so the player can pick it up without a reload. */
export function subscribePanSources(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const asked = new Set<string>();
const projectKey = (workspace: string, slug: string) => `${workspace}\n${slug}`;

export function panKey(pan: number): string {
  return pan.toFixed(2);
}

/** The WAV files each asset needs, by pan; undefined when no clip is panned. */
export function panSourcesFor(workspace: string, slug: string): PanSources | undefined {
  const map = maps.get(projectKey(workspace, slug));
  return map && Object.keys(map).length ? map : undefined;
}

/** The same map as URLs the player page can fetch. */
export function panUrlsFor(workspace: string, slug: string): PanSources | undefined {
  const map = panSourcesFor(workspace, slug);
  if (!map) return undefined;
  const urls: PanSources = {};
  for (const [assetId, byPan] of Object.entries(map)) {
    urls[assetId] = Object.fromEntries(Object.entries(byPan).map(([pan, file]) => [pan, convertFileSrc(file)]));
  }
  return urls;
}

/** A clip's audio is panned only when a WAV can replace it: a speed curve drives its own sound. */
export function clipHasPan(clip: Clip): clip is (AudioClip | VideoClip) & { pan: number } {
  if (clip.type !== "audio" && clip.type !== "video") return false;
  if (clip.type === "video" && clip.speedCurve) return false;
  return typeof clip.pan === "number" && Math.abs(clip.pan) >= 0.005;
}

function remember(workspace: string, slug: string, assetId: string, pan: number, file: string) {
  const key = projectKey(workspace, slug);
  const map = maps.get(key) ?? {};
  map[assetId] = { ...(map[assetId] ?? {}), [panKey(pan)]: file };
  maps.set(key, map);
  for (const l of listeners) l();
}

/** The (asset, pan) pairs the project's timeline needs, once each. */
export function panPairs(timeline: { compositions: { tracks: { clips: Clip[] }[] }[] }): Array<[string, number]> {
  const pairs = new Map<string, number>();
  for (const comp of timeline.compositions)
    for (const track of comp.tracks)
      for (const clip of track.clips) if (clipHasPan(clip)) pairs.set(`${clip.assetId}\n${panKey(clip.pan)}`, clip.pan);
  return [...pairs].map(([k, pan]) => [k.split("\n")[0], pan]);
}

/** Asks the loudness-side of the app for every panned WAV the timeline needs. A clip plays
 *  un-panned until its WAV is ready; a pan of 0 changes nothing and asks for nothing. */
export function usePanSources(workspace: string, slug: string): void {
  const timeline = useTimeline();
  useEffect(() => {
    if (!timeline) return;
    void (async () => {
      for (const [assetId, pan] of panPairs(timeline)) {
        const key = `${projectKey(workspace, slug)}\n${assetId}\n${panKey(pan)}`;
        if (asked.has(key)) continue;
        asked.add(key);
        try {
          remember(workspace, slug, assetId, pan, await pannedAudio(workspace, slug, assetId, pan));
        } catch {
          asked.delete(key);
        }
      }
    })();
  }, [timeline, workspace, slug]);
}
