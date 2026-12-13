// The smooth preview of the scenes, player side: what a scene draws, kept as short MP4s (Nyxs: src/lib/video/
// scenePreview.ts), played instead of drawing the scene live. Pictures are decoded by number and drawn at the frame
// Remotion is on (scenePreviewClip.tsx), so they follow its clock at any speed, backwards, in a loop and after a
// jump: a <video> has a clock of its own, and drifts. Only nyxs/player.tsx turns this on, for its own page: a render,
// a still, a contact sheet or a check never has it, and draws the scene itself.

import { PreviewVideo, browserDecoding, type DecodeEnv } from "./previewVideo";
import { previewFits, segmentAt, upcomingFrames, type PreviewClock, type PreviewSource } from "./scenePreviewRules";
import type { Clip, Composition } from "./schema";

/** Pictures kept ready ahead of the one on screen: while playing, half a second of the clock. */
const READY_SECONDS = 0.5;
const READY_PAUSED = 6;
/** Files opened this long before they are needed. */
const AHEAD_SECONDS = 2;
/** A scene about to play live (a stretch with no preview yet) gets ready this long before. */
const LIVE_AHEAD_SECONDS = 1;
/** Nyxs keeps one picture of every n above this many a second (contract with src-tauri/src/video/scene_preview.rs). */
const PREVIEW_FPS = 30;

export class ScenePreviews {
  private readonly env: DecodeEnv | null;
  private sources: Record<string, PreviewSource> = {};
  private readonly videos = new Map<string, PreviewVideo>();
  /** Clips whose preview couldn't be read or came too late: drawn live until there is another or playback stops. */
  private readonly broken = new Map<string, string>();
  private readonly late = new Set<string>();
  private composition: Composition | null = null;
  private clock: PreviewClock = { playing: false, rate: 1, durationInFrames: 1, loop: null };
  private frame = 0;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly pictureListeners = new Map<string, Set<() => void>>();

  /** A scene has drawn the frame it is paused on: the clip and the frame of the composition. */
  onDrawn: ((clipId: string, frame: number) => void) | null = null;

  /** Without `env` (a page that can't decode video by hand) there is never a preview to show. */
  constructor(env: DecodeEnv | null) {
    this.env = env;
  }

  drawn(clipId: string, local: number): void {
    for (const track of this.composition?.tracks ?? []) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) this.onDrawn?.(clipId, clip.from + local);
    }
  }

  /** For useSyncExternalStore: changes with what is ready and with play and pause, not with each frame. */
  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  readonly state = () => this.version;

  onPicture(clipId: string, f: () => void): () => void {
    const set = this.pictureListeners.get(clipId) ?? new Set();
    this.pictureListeners.set(clipId, set.add(f));
    return () => {
      set.delete(f);
    };
  }

  get possible(): boolean {
    return this.env !== null;
  }

  get playing(): boolean {
    return this.clock.playing;
  }

  /** What is ready now, whole: a clip that isn't here has none. */
  setSources(ready: Record<string, PreviewSource>): void {
    const sources = this.env ? ready : {};
    this.sources = sources;
    for (const [id, video] of this.videos) {
      const s = sources[id];
      if (s && this.broken.get(id) !== s.key) video.setSegments(s.segments);
      else {
        video.release();
        this.videos.delete(id);
      }
    }
    this.changed();
  }

  setComposition(composition: Composition | null): void {
    if (this.composition === composition) return;
    this.composition = composition;
    this.changed();
  }

  setClock(clock: PreviewClock): void {
    const c = this.clock;
    const same =
      c.playing === clock.playing && c.rate === clock.rate && c.durationInFrames === clock.durationInFrames && c.loop?.in === clock.loop?.in && c.loop?.last === clock.loop?.last;
    if (same) return;
    if (!clock.playing) this.late.clear();
    this.clock = clock;
    this.changed();
  }

  /** The composition's frame on screen. */
  at(frame: number): void {
    if (frame === this.frame) return;
    this.frame = frame;
    this.read();
  }

  /** The preview of this clip can stand for it at a frame of the clip. */
  covers(clip: Clip, local: number): boolean {
    const s = this.sources[clip.id];
    return !!s && !!this.composition && this.broken.get(clip.id) !== s.key && !this.late.has(clip.id) && previewFits(s, this.composition, clip, clip.from + local);
  }

  has(clipId: string): boolean {
    return this.sources[clipId] !== undefined;
  }

  picture(clipId: string, local: number): VideoFrame | null {
    return this.videos.get(clipId)?.picture(local) ?? null;
  }

  /** The next frame of the clip that will play live, when it is close: the scene gets ready on it meanwhile. */
  liveSoon(clip: Clip, local: number, visibleFrames: number): number | null {
    if (!this.clock.playing || !this.composition) return null;
    const count = Math.ceil(this.composition.fps * LIVE_AHEAD_SECONDS * Math.max(1, Math.abs(this.clock.rate)));
    for (const f of upcomingFrames(clip.from + local, count, this.clock)) {
      const at = f - clip.from;
      if (at >= 0 && at < visibleFrames && !this.covers(clip, at)) return at;
    }
    return null;
  }

  /** Its picture didn't come in time: live until playback stops or jumps back here later. */
  giveUp(clipId: string): void {
    this.late.add(clipId);
    this.changed();
  }

  dispose(): void {
    for (const v of this.videos.values()) v.release();
    this.videos.clear();
  }

  private changed(): void {
    this.version++;
    this.read();
    this.listeners.forEach((f) => f());
  }

  /** Tells each clip's video which pictures come next, also those of a clip that isn't on screen yet. */
  private read(): void {
    const { composition: comp, env } = this;
    if (!comp || !env) return;
    const { playing, rate } = this.clock;
    const speed = Math.max(1, Math.abs(rate));
    const ready = playing ? Math.min(60, Math.ceil(comp.fps * READY_SECONDS * speed)) : READY_PAUSED;
    const frames = upcomingFrames(this.frame, Math.ceil(comp.fps * AHEAD_SECONDS * speed), this.clock);
    for (const track of comp.tracks) {
      if (track.hidden) continue;
      for (const clip of track.clips) {
        const s = clip.type === "scene" ? this.sources[clip.id] : undefined;
        if (!s || this.broken.get(clip.id) === s.key) continue;
        const inClip = (f: number) => segmentAt(s.segments, f - clip.from) !== null;
        const ahead = frames.filter(inClip);
        let video = this.videos.get(clip.id);
        if (ahead.length === 0) {
          video?.release();
          continue;
        }
        if (!video) {
          video = new PreviewVideo(
            env,
            s.segments,
            Math.max(1, Math.ceil(comp.fps / PREVIEW_FPS)),
            () => this.pictureListeners.get(clip.id)?.forEach((f) => f()),
            (e) => {
              console.warn(`The preview of clip ${clip.id} can't be played:`, e);
              this.broken.set(clip.id, this.sources[clip.id]?.key ?? s.key);
              this.changed();
            },
          );
          this.videos.set(clip.id, video);
        }
        // A clip that starts within those two seconds has its first pictures ready for the cut.
        const soon = frames.slice(0, ready).filter(inClip);
        const local = (f: number) => f - clip.from;
        video.want((soon.length ? soon : ahead.slice(0, READY_PAUSED)).map(local), ahead.map(local));
      }
    }
  }
}

let previews: ScenePreviews | null = null;

/** Turns the previews on for this page. Called by the player only. */
export function startScenePreviews(env: DecodeEnv | null = browserDecoding()): ScenePreviews {
  previews ??= new ScenePreviews(env);
  return previews;
}

/** Null anywhere but in the player. */
export const scenePreviews = (): ScenePreviews | null => previews;
