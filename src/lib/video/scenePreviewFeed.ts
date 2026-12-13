// Keeps the player supplied with the scenes' smooth previews (scenePreview.ts): asks for them a moment after the
// last change, never while it plays, and hands over only what shows the scenes as they are now.

import { useSyncExternalStore } from "react";
import type { PlayerScenePreview } from "./playerProtocol";
import type { ScenePreviewRequest, ScenePreviewStatus } from "./scenePreview";
import { clipEnd, type Clip, type Composition, type SceneClip, type Timeline } from "./timelineSchema";
import { getPlayhead, subscribePlayhead } from "./timelineStore";

/** After the last change, so a run of edits asks once. */
export const ASK_AFTER_MS = 2_500;

export interface ScenePreviewFeedDeps {
  request(request: ScenePreviewRequest): Promise<ScenePreviewStatus>;
  /** timeline.json is what the request reads. */
  save(): Promise<void>;
  playhead(): number;
  send(previews: Record<string, PlayerScenePreview>): void;
  warn(message: string): void;
}

interface Entry {
  /** What the clip drew when it was asked for. */
  sig: string;
  status: ScenePreviewStatus | null;
  forced: boolean;
}

/** Everything in the document that changes what a scene draws: another value and its preview no longer counts. Where
 *  it is, its name, its transform or its effects don't: the player puts them on the preview as on the scene. */
function signature(timeline: Timeline, comp: Composition, clip: SceneClip, next: Clip | undefined): string {
  const props = JSON.stringify(clip.props ?? {});
  const tail = next?.transitionIn && next.transitionIn.kind !== "none" && next.from === clipEnd(clip) ? next.transitionIn.durationInFrames : 0;
  // A scene can write with a font the composition's texts bring.
  const families = comp.tracks.flatMap((t) => t.clips.flatMap((c) => (c.type === "text" || c.type === "captions" ? (c.style.fontFamily ?? []) : [])));
  const media = timeline.assets.filter((a) => a.kind === "font" || props.includes(a.id) || props.includes(a.src)).map((a) => [a.id, a.src]);
  return JSON.stringify([clip.file, clip.exportName, props, clip.durationInFrames, tail, comp.id, comp.width, comp.height, comp.fps, comp.background, media, [...new Set(families)].sort()]);
}

/** The scene clips on screen in this composition, with what each draws. */
function scenesOf(timeline: Timeline, compositionId: string): { clip: SceneClip; sig: string }[] {
  const comp = timeline.compositions.find((c) => c.id === compositionId);
  if (!comp) return [];
  return comp.tracks
    .filter((t) => !t.hidden)
    .flatMap((t) => t.clips.flatMap((clip, i) => (clip.type === "scene" ? [{ clip, sig: signature(timeline, comp, clip, t.clips[i + 1]) }] : [])));
}

const far = (clip: Clip, frame: number) => (frame < clip.from ? clip.from - frame : Math.max(0, frame - clipEnd(clip) + 1));

export class ScenePreviewFeed {
  private readonly deps: ScenePreviewFeedDeps;
  private timeline: Timeline | null = null;
  private compositionId: string | null = null;
  private scenes: { clip: SceneClip; sig: string }[] = [];
  private readonly entries = new Map<string, Entry>();
  /** News of a version whose answer hasn't arrived yet. */
  private readonly early = new Map<string, ScenePreviewStatus>();
  private readonly stuttered = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active = false;
  private playing = false;
  private sent = "{}";
  /** What the player has. */
  given: Record<string, PlayerScenePreview> = {};
  private asking = 0;
  private withheld = 0;

  constructor(deps: ScenePreviewFeedDeps) {
    this.deps = deps;
  }

  /** The document changed: previews of a scene that draws something else go at once. */
  document(timeline: Timeline, compositionId: string): void {
    if (timeline === this.timeline && compositionId === this.compositionId) return;
    if (compositionId !== this.compositionId) this.entries.clear();
    this.timeline = timeline;
    this.compositionId = compositionId;
    this.scenes = scenesOf(timeline, compositionId);
    for (const [id, entry] of this.entries) if (!this.scenes.some((s) => s.clip.id === id && s.sig === entry.sig)) this.entries.delete(id);
    this.hand();
    this.later();
  }

  /** The scenes' code was built again. */
  rebuilt(): void {
    this.entries.clear();
    this.early.clear();
    this.stuttered.clear();
    this.hand();
    this.later();
  }

  /** On screen with its page up: only then is there someone to draw for. */
  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (active) this.later();
  }

  setPlaying(playing: boolean): void {
    if (this.playing === playing) return;
    this.playing = playing;
    if (!playing) this.later();
  }

  /** The playhead rests somewhere else: that part is drawn first. */
  moved(): void {
    if (!this.playing && this.scenes.some((s) => this.entries.get(s.clip.id)?.status?.state === "drawing" || this.entries.get(s.clip.id)?.status?.state === "queued")) this.later();
  }

  /** A scene that looked light lost frames while it played. */
  stutter(clipId: string): void {
    const entry = this.entries.get(clipId);
    if (entry?.status?.state !== "notNeeded" || entry.forced) return;
    this.stuttered.add(clipId);
    this.later();
  }

  heard(status: ScenePreviewStatus): void {
    if (status.compositionId !== this.compositionId) return;
    const entry = this.entries.get(status.clipId);
    if (!entry) return;
    if (!entry.status) this.early.set(status.clipId, status);
    else if (entry.status.key === status.key) {
      entry.status = status;
      this.hand();
    } else this.early.set(status.clipId, status);
  }

  /** A new page has nothing. */
  resend(): void {
    this.sent = "";
    this.hand();
  }

  /** The player has none while `run` lasts: what the agent judges is the scene itself. */
  async without<T>(run: () => Promise<T>): Promise<T> {
    this.withheld++;
    this.hand();
    try {
      return await run();
    } finally {
      this.withheld--;
      this.hand();
    }
  }

  status(clipId: string): ScenePreviewStatus | null {
    return this.entries.get(clipId)?.status ?? null;
  }

  all(): ScenePreviewStatus[] {
    return this.scenes.flatMap((s) => this.status(s.clip.id) ?? []);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.asking++;
    this.active = false;
  }

  private later(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.ask();
    }, ASK_AFTER_MS);
  }

  private async ask(): Promise<void> {
    if (!this.active || this.playing || !this.timeline) return;
    const turn = ++this.asking;
    const frame = this.deps.playhead();
    const wanted = this.scenes
      .filter(({ clip }) => {
        const entry = this.entries.get(clip.id);
        const state = entry?.status?.state;
        return !entry || !entry.status || state === "queued" || state === "drawing" || this.stuttered.has(clip.id);
      })
      .sort((a, b) => far(a.clip, frame) - far(b.clip, frame));
    if (!wanted.length) return;
    await this.deps.save();
    for (const { clip, sig } of wanted) {
      if (turn !== this.asking || !this.active || this.playing) return;
      const known = this.entries.get(clip.id);
      const entry: Entry = known?.sig === sig ? known : { sig, status: null, forced: false };
      const force = entry.forced || this.stuttered.delete(clip.id);
      entry.forced = force;
      this.entries.set(clip.id, entry);
      const inside = frame >= clip.from && frame < clipEnd(clip);
      try {
        const status = await this.deps.request({
          compositionId: this.compositionId as string,
          clipId: clip.id,
          ...(inside && frame > clip.from ? { nearFrame: frame - clip.from } : {}),
          ...(force ? { force } : {}),
        });
        // Changed or closed meanwhile: that answer is about another version.
        if (this.entries.get(clip.id) !== entry) continue;
        const news = this.early.get(clip.id);
        this.early.delete(clip.id);
        entry.status = news && news.key === status.key && news.done >= status.done ? news : status;
        this.hand();
      } catch (e) {
        if (this.entries.get(clip.id) === entry && !entry.status) this.entries.delete(clip.id);
        this.deps.warn(`[video] no smooth preview for clip ${clip.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** Gives the player what can be used now, when it isn't what it already has. */
  private hand(): void {
    const previews: Record<string, PlayerScenePreview> = {};
    for (const s of this.withheld ? [] : this.all()) {
      if (s.state === "unsupported" || s.state === "error" || !s.segments.length) continue;
      previews[s.clipId] = { key: s.key, segments: s.segments, transparent: s.transparent };
    }
    const json = JSON.stringify(previews);
    if (json !== this.sent) {
      this.sent = json;
      this.given = previews;
      this.deps.send(previews);
    }
    changed();
  }
}

// The feed of the project on screen, for the notice over the player and the agent's snapshot.

let current: ScenePreviewFeed | null = null;
const listeners = new Set<() => void>();
function changed() {
  listeners.forEach((f) => f());
}

export function setScenePreviewFeed(feed: ScenePreviewFeed | null): void {
  current = feed;
  changed();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

/** How much is ready of the preview the frame on screen is missing, in percent; null when it misses none. */
export function missingPreview(comp: Composition | null, frame: number, statusOf: (clipId: string) => ScenePreviewStatus | null): number | null {
  for (const track of comp?.tracks ?? []) {
    if (track.hidden) continue;
    const clip = track.clips.find((c) => c.type === "scene" && c.from <= frame && frame < clipEnd(c));
    const s = clip && statusOf(clip.id);
    if (!clip || !s || (s.state !== "queued" && s.state !== "drawing")) continue;
    const at = frame - clip.from;
    if (s.segments.some((g) => at >= g.from && at < g.from + g.durationInFrames)) continue;
    return s.total > 0 ? Math.min(99, Math.floor((s.done / s.total) * 100)) : 0;
  }
  return null;
}

const subscribeBoth = (f: () => void) => {
  const off = [subscribe(f), subscribePlayhead(f)];
  return () => off.forEach((o) => o());
};

/** `missingPreview` at the playhead: renders again when the number changes, not with each frame. */
export function useMissingPreview(comp: Composition | null): number | null {
  const now = () => missingPreview(comp, getPlayhead(), (id) => current?.status(id) ?? null);
  return useSyncExternalStore(subscribeBoth, now, now);
}

const NONE: Record<string, PlayerScenePreview> = {};

/** What the editor's player has, for another one on the same document (the before/after curtain). */
export const useGivenPreviews = () => useSyncExternalStore(subscribe, () => current?.given ?? NONE, () => NONE);

const REASONS: Record<string, string> = {
  project: "a Remotion project of its own",
  sound: "it has sound of its own",
};

/** For the agent: what the user sees while it plays. Null with no scenes. */
export function scenePreviewText(comp: Composition): string | null {
  const scenes = comp.tracks.filter((t) => !t.hidden).flatMap((t) => t.clips.filter((c) => c.type === "scene"));
  if (!scenes.length || !current) return null;
  const said = scenes.map((c) => {
    const s = current?.status(c.id);
    if (!s) return `${c.id} not asked for yet`;
    switch (s.state) {
      case "ready":
        return `${c.id} ready`;
      case "notNeeded":
        return `${c.id} not needed (plays well live)`;
      case "unsupported":
        return `${c.id} played live${s.reason ? ` (${REASONS[s.reason] ?? s.reason})` : ""}`;
      case "error":
        return `${c.id} failed, played live${s.reason ? `: ${s.reason}` : ""}`;
      default:
        return `${c.id} ${s.state === "queued" ? "waiting its turn" : "being prepared"}, ${s.total > 0 ? Math.floor((s.done / s.total) * 100) : 0}% ready`;
    }
  });
  return `Smooth preview of the scenes (only what the user sees while playing; paused, captures and renders always draw the scene itself): ${said.join("; ")}.`;
}
