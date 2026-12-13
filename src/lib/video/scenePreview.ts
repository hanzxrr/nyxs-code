// The smooth preview of a scene clip: what the scene draws, kept as short MP4s that the player plays
// instead of drawing the scene live. Paused, the player shows the real scene; a render never uses it.
// Made in the background by src-tauri/src/video/scene_preview.rs.

import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";

export interface ScenePreviewRequest {
  compositionId: string;
  clipId: string;
  /** The clip's frame to start from, so what the user is about to watch is ready first. Default 0. */
  nearFrame?: number;
  /** Draw it even if the scene looks light enough to play live (the player saw it stutter). */
  force?: boolean;
}

/** A stretch of the clip that is ready. Stretches never overlap and come in order; there may be gaps. */
export interface ScenePreviewSegment {
  /** First frame, counted from the clip's start. */
  from: number;
  durationInFrames: number;
  /** Path on the project's player server, with Range support ("/scene-preview/<key>/0.mp4"). No sound. */
  url: string;
}

export type ScenePreviewState =
  /** Plays well live: nothing to draw. */
  | "notNeeded"
  /** Can't be replaced by a picture (`reason`: "sound", "timeline" or "project"): always played live. */
  | "unsupported"
  | "queued"
  | "drawing"
  | "ready"
  | "error";

export interface ScenePreviewStatus {
  workspace: string;
  slug: string;
  compositionId: string;
  clipId: string;
  /** What the scene draws, as a hash: any change to its code, props, length, media or format gives another. */
  key: string;
  state: ScenePreviewState;
  /** Frames ready, of the clip's `total`: its length and, when the next clip comes in with a transition right after
   *  it, the frames it stays on screen meanwhile. */
  done: number;
  total: number;
  segments: ScenePreviewSegment[];
  /** The scene draws a see-through background: usable only with nothing visible under the clip. */
  transparent: boolean;
  reason?: string;
}

/** Asks for a clip's preview as it is saved now, and answers at once with what there is. A newer version
 *  of the same clip stops the work on the older one. */
export const requestScenePreview = (workspace: string, slug: string, request: ScenePreviewRequest) =>
  invoke<ScenePreviewStatus>("video_scene_preview", { workspace, slug, request });

/** Stops drawing this project's previews (it was closed). What is ready stays on disk. */
export const stopScenePreviews = (workspace: string, slug: string) =>
  invoke<void>("video_scene_preview_stop", { workspace, slug });

/** Every change: a segment ready, finished, failed. */
export const onScenePreview = (cb: (s: ScenePreviewStatus) => void) =>
  listen<ScenePreviewStatus>("video-scene-preview", (e) => cb(e.payload));
