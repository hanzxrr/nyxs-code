import { useEffect, useMemo, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { invoke } from "@/lib/ipc";
import { LruMap } from "@/lib/lruMap";

export interface MediaProject {
  workspace: string;
  slug: string;
}

// The latest results are kept: the backend caches on disk too, but this avoids an IPC round trip
// every time a clip scrolls back into view. Bounded, since an editing session goes over many
// assets and zoom levels, and nothing else ever let them go.
const thumbs = new LruMap<string, Promise<string[]>>(256);
const waves = new LruMap<string, Promise<number[]>>(128);

function thumbnails(p: MediaProject, assetId: string, count: number): Promise<string[]> {
  const key = `${p.workspace}\n${p.slug}\n${assetId}\n${count}`;
  let hit = thumbs.get(key);
  if (!hit) {
    hit = invoke<string[]>("video_thumbnails", { workspace: p.workspace, slug: p.slug, assetId, count })
      .then((paths) => paths.map((path) => convertFileSrc(path)))
      .catch(() => {
        thumbs.delete(key);
        return [];
      });
    thumbs.set(key, hit);
  }
  return hit;
}

function waveform(p: MediaProject, assetId: string, buckets: number): Promise<number[]> {
  const key = `${p.workspace}\n${p.slug}\n${assetId}\n${buckets}`;
  let hit = waves.get(key);
  if (!hit) {
    hit = invoke<number[]>("video_waveform", { workspace: p.workspace, slug: p.slug, assetId, buckets }).catch(() => {
      waves.delete(key);
      return [];
    });
    waves.set(key, hit);
  }
  return hit;
}

/** Thumbnail URLs spread evenly over the asset, or [] while loading / on failure. */
export function useThumbnails(project: MediaProject | null, assetId: string | null, count: number): string[] {
  const [result, setResult] = useState<{ key: string; urls: string[] } | null>(null);
  const key = project && assetId ? `${project.workspace}\n${project.slug}\n${assetId}\n${count}` : "";
  useEffect(() => {
    if (!project || !assetId) return;
    let live = true;
    void thumbnails(project, assetId, count).then((urls) => {
      if (live) setResult({ key, urls });
    });
    return () => {
      live = false;
    };
  }, [project, assetId, count, key]);
  return result?.key === key ? result.urls : [];
}

/** Frames of the frame strip are asked for in blocks this big, so scrolling reuses the ones
 *  already extracted instead of asking for the whole visible range again. */
export const FRAME_BLOCK = 16;

/** A few screens of the frame strip at every zoom in use. */
const frameBlocks = new LruMap<string, Promise<Map<number, string>>>(512);
const NO_FRAMES: Map<number, string> = new Map();

/** One block of consecutive asset frames, as a map from frame number to its image. */
function frameBlock(p: MediaProject, assetId: string, from: number, count: number): Promise<Map<number, string>> {
  const key = `${p.workspace}\n${p.slug}\n${assetId}\n${from}\n${count}`;
  let hit = frameBlocks.get(key);
  if (!hit) {
    hit = invoke<string[]>("video_frames", { workspace: p.workspace, slug: p.slug, assetId, from, count })
      .then((paths) => new Map(paths.map((path, i) => [from + i, convertFileSrc(path)] as const)))
      .catch(() => {
        frameBlocks.delete(key);
        return NO_FRAMES;
      });
    frameBlocks.set(key, hit);
  }
  return hit;
}

/** The exact frames of a video asset, by frame number, or an empty map while loading / on
 *  failure. `blocks` is the comma-separated start of each block of FRAME_BLOCK frames. */
export function useFrames(project: MediaProject | null, assetId: string | null, blocksKey: string, total: number): Map<number, string> {
  const [result, setResult] = useState<{ key: string; urls: Map<number, string> } | null>(null);
  const blocks = useMemo(() => (blocksKey ? blocksKey.split(",").map(Number) : []), [blocksKey]);
  const key = project && assetId && blocksKey ? `${project.workspace}\n${project.slug}\n${assetId}\n${blocksKey}` : "";
  useEffect(() => {
    if (!project || !assetId || blocks.length === 0) return;
    let live = true;
    const asks = blocks.map((from) => frameBlock(project, assetId, from, Math.max(1, Math.min(FRAME_BLOCK, total - from))));
    void Promise.all(asks).then((maps) => {
      const merged = new Map<number, string>();
      for (const m of maps) for (const [frame, url] of m) merged.set(frame, url);
      if (live) setResult({ key, urls: merged });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `blocks` is derived from `key`.
  }, [project, assetId, key, total]);
  return result?.key === key ? result.urls : NO_FRAMES;
}

/** Peaks (0..1) over the whole asset, or [] while loading / on failure. */
export function useWaveform(project: MediaProject | null, assetId: string | null, buckets: number): number[] {
  const [result, setResult] = useState<{ key: string; peaks: number[] } | null>(null);
  const key = project && assetId ? `${project.workspace}\n${project.slug}\n${assetId}\n${buckets}` : "";
  useEffect(() => {
    if (!project || !assetId) return;
    let live = true;
    void waveform(project, assetId, buckets).then((peaks) => {
      if (live) setResult({ key, peaks });
    });
    return () => {
      live = false;
    };
  }, [project, assetId, buckets, key]);
  return result?.key === key ? result.peaks : [];
}
