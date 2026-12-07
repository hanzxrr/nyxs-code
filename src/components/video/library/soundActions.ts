import { useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { invoke } from "@/lib/ipc";
import { placeCues, readCues, sfx, soundLibrary, type LibraryTake, type SfxKind } from "@/lib/video/sfxTool";
import { MUSIC_PREVIEW_SECS, placeMusic, voiceRangesOf } from "@/lib/video/soundPresets";
import { getPlayhead, getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import { music, type MusicMood } from "@/lib/video/videoApi";

/** What a sound card carries while dragged: made when it lands, by the agent's own tools. */
export type SoundDrag = { type: "sfx"; kind: SfxKind } | { type: "music"; mood: MusicMood };

type Jobs = { busy: string[]; error: string | null };
let jobs: Jobs = { busy: [], error: null };
const listeners = new Set<() => void>();
const setJobs = (next: Jobs) => {
  jobs = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The sounds being made for the timeline now, and the last failure. */
export const useSoundJobs = () => useSyncExternalStore(subscribe, () => jobs);
export const clearSoundError = () => setJobs({ ...jobs, error: null });

export const soundJobKey = (d: SoundDrag) => (d.type === "sfx" ? `sfx:${d.kind}` : `music:${d.mood}`);

/** Places the sound where it was dropped: an effect hits on `frame`, as `sfx` with `[{kind, frame}]`
 *  does; music starts at 0 and ducks under the voice, as `music` with only its mood does. */
export async function dropSound(d: SoundDrag, frame: number, describeError: (e: unknown) => string): Promise<void> {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  if (!s.project || !comp) return;
  const { workspace, slug } = s.project;
  const key = soundJobKey(d);
  setJobs({ busy: [...jobs.busy, key], error: null });
  try {
    if (d.type === "sfx") {
      const at = Math.max(0, Math.min(comp.durationInFrames - 1, Math.round(frame)));
      const { cues, sounds } = readCues([{ kind: d.kind, frame: at }], comp);
      const made = await sfx(workspace, slug, sounds);
      timelineActions.apply((tl, c) => placeCues(tl, c, cues, made, false, getPlayhead()).timeline);
    } else {
      const m = await music(workspace, slug, { mood: d.mood, durationSecs: comp.durationInFrames / comp.fps, voiceRanges: voiceRangesOf(comp) });
      timelineActions.apply((tl, c) => placeMusic(tl, c, m, getPlayhead()).timeline);
    }
    setJobs({ ...jobs, busy: jobs.busy.filter((k) => k !== key) });
  } catch (e) {
    setJobs({ busy: jobs.busy.filter((k) => k !== key), error: describeError(e) });
  }
}

/** The user's sound library: the take an effect plays first (seed 1) per kind. */
export interface Library {
  first: Map<SfxKind, LibraryTake & { url: string }>;
  missing: Set<SfxKind>;
}

let library: Promise<Library> | null = null;
export function loadLibrary(fresh = false): Promise<Library> {
  if (!library || fresh) {
    library = soundLibrary({ action: "list" }).then((r) => {
      const first = new Map<SfxKind, LibraryTake & { url: string }>();
      for (const take of r.takes ?? []) {
        if (take.describe || first.has(take.kind)) continue;
        first.set(take.kind, { ...take, url: convertFileSrc(`${r.dir}/${take.file}`) });
      }
      return { first, missing: new Set(r.missing ?? []) };
    });
    library.catch(() => (library = null));
  }
  return library;
}

/** Records a kind the library doesn't have yet, with the user's ElevenLabs key. */
export const recordKind = (kind: SfxKind) => soundLibrary({ action: "make", kinds: [kind] });

const previews = new Map<string, Promise<string>>();
/** A mood's hover sample, composed once per project with the default seed and kept in its cache. */
export function musicPreviewUrl(mood: MusicMood): Promise<string> | null {
  const s = getTimelineState();
  if (!s.project) return null;
  const { workspace, slug } = s.project;
  const key = `${workspace}|${slug}|${mood}`;
  let p = previews.get(key);
  if (!p) {
    p = invoke<{ path: string }>("video_music", { workspace, slug, request: { mood, durationSecs: MUSIC_PREVIEW_SECS, seed: 1, preview: true }, jobId: null }).then((r) => convertFileSrc(r.path));
    p.catch(() => previews.delete(key));
    previews.set(key, p);
  }
  return p;
}

// One sound at a time: the hovered one. Progress is read by the row that owns it.
type Playing = { id: string; progress: number } | null;
let playing: Playing = null;
let audio: HTMLAudioElement | null = null;
let raf = 0;
const playListeners = new Set<() => void>();
const setPlaying = (p: Playing) => {
  playing = p;
  for (const l of playListeners) l();
};
const subscribePlaying = (l: () => void) => {
  playListeners.add(l);
  return () => void playListeners.delete(l);
};

/** 0 to 1 while `id` plays, null otherwise. */
export const usePreviewProgress = (id: string) =>
  useSyncExternalStore(subscribePlaying, () => (playing?.id === id ? playing.progress : null));

export function playPreview(id: string, url: string, maxSecs?: number): void {
  stopPreview();
  const a = new Audio(url);
  audio = a;
  setPlaying({ id, progress: 0 });
  const tick = () => {
    if (audio !== a) return;
    const total = Math.min(Number.isFinite(a.duration) ? a.duration : Infinity, maxSecs ?? Infinity);
    const p = Number.isFinite(total) && total > 0 ? Math.min(1, a.currentTime / total) : 0;
    if (maxSecs !== undefined && a.currentTime >= maxSecs) return stopPreview();
    setPlaying({ id, progress: p });
    raf = requestAnimationFrame(tick);
  };
  a.onended = () => {
    if (audio === a) stopPreview();
  };
  void a.play().then(() => (raf = requestAnimationFrame(tick))).catch(() => {
    if (audio === a) stopPreview();
  });
}

export function stopPreview(id?: string): void {
  if (id !== undefined && playing?.id !== id) return;
  cancelAnimationFrame(raf);
  if (audio) {
    audio.onended = null;
    audio.pause();
    audio = null;
  }
  if (playing) setPlaying(null);
}
