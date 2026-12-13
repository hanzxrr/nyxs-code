// A frame as a picture: from the player on screen, or rendered by Remotion.

import { invoke } from "@/lib/ipc";
import { toJpeg } from "@/lib/browserTools";
import { formatTimecode } from "@/components/video/timecode";
import { VideoToolError } from "@/lib/video/agentEdits";
import { type Composition, clipEnd } from "@/lib/video/timelineSchema";
import { still } from "@/lib/video/videoApi";
import { boundsOf, logVideoEvent, playerOf, shellOnScreen, type VideoCallContext, type VideoTarget } from "@/lib/video/videoControl";
import type { VideoToolResult } from "./toolDef";
import { errText, wait } from "./shared";
import { ensureRuntime } from "./jobs";

export function frames(n: number): Promise<void> {
  return new Promise((resolve) => {
    let left = n;
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
    // A minimized window gets no frames.
    setTimeout(resolve, 100);
  });
}

/** The window area as the app's own webview draws it (see preview_capture_png), as a JPEG. */
export async function captureArea(b: { x: number; y: number; width: number; height: number }, max = 1280): Promise<{ data: string; width: number; height: number }> {
  const png = await invoke<string>("preview_capture_png", { ...b, tab: null });
  return toJpeg(png, max);
}

/** Where the composition sits inside the player's iframe: fitted and centered, or the whole
 *  iframe when the player is zoomed. */
function compositionArea(iframe: HTMLIFrameElement, comp: Composition, zoom: "fit" | number) {
  const b = boundsOf(iframe);
  if (!b) return null;
  if (zoom !== "fit") return b;
  const k = Math.min(b.width / comp.width, b.height / comp.height);
  const width = comp.width * k;
  const height = comp.height * k;
  return { x: b.x + (b.width - width) / 2, y: b.y + (b.height - height) / 2, width, height };
}

const PLAYER_WAIT_MS = 20_000;
const MIN_CAPTURE_WIDTH = 480;
/** A scene that still isn't drawn by then is captured as it is. */
const SCENE_WAIT_MS = 8_000;

/** A capture from the player past this waited for something. */
export const SLOW_CAPTURE_MS = 2_500;

/** The frame as the on-screen player shows it, or null when it can't be taken from there. */
export async function capturePlayer(t: VideoTarget, comp: Composition, frame: number): Promise<VideoToolResult | null> {
  if (!shellOnScreen(t)) return null;
  const player = (() => {
    try {
      return playerOf(t);
    } catch {
      return null;
    }
  })();
  if (!player) return null;
  const until = Date.now() + PLAYER_WAIT_MS;
  while (!player.state().ready) {
    if (player.state().startError || player.state().timedOut || Date.now() > until) return null;
    await wait(100);
  }
  // The scene itself, also if the user was watching its smooth preview.
  return player.realScenes(async () => {
    if (player.state().playing) player.actions().pause();
    t.setPlayhead(frame);
    // The player paints the frame after the seek; footage takes longer to decode than the rest.
    const footage = comp.tracks.some((tr) => !tr.hidden && tr.clips.some((c) => (c.type === "video" || c.type === "scene") && c.from <= frame && frame < clipEnd(c)));
    await frames(2);
    await wait(footage ? 900 : 300);
    // A 3D scene that wasn't at this moment yet can take seconds to load and draw it.
    const scenes = comp.tracks.flatMap((tr) => (tr.hidden ? [] : tr.clips.filter((c) => c.type === "scene" && c.from <= frame && frame < clipEnd(c)).map((c) => c.id)));
    await player.scenesDrawn(scenes, frame, SCENE_WAIT_MS);
    const iframe = player.iframe();
    const area = iframe && compositionArea(iframe, comp, player.state().zoom);
    // In a narrow panel the picture is too small to judge text: the render has every pixel.
    if (!area || area.width < MIN_CAPTURE_WIDTH) return null;
    const shot = await player.cleanOverlay(() => captureArea(area));
    return {
      text: `Frame ${frame} of "${comp.id}" (${formatTimecode(frame, comp.fps)}), ${shot.width}x${shot.height}, as the live player draws it (captured from the app's webview, without the selection box).`,
      image: { data: shot.data, mediaType: "image/jpeg" },
    };
  });
}

/** The frame rendered by Remotion, as an export would have it. */
export async function renderFrame(t: VideoTarget, comp: Composition, frame: number, why: string, ctx: VideoCallContext): Promise<VideoToolResult> {
  await ensureRuntime(ctx.toolCallId);
  await t.flush();
  const path = await still(t.workspace, t.slug, comp.id, frame).catch((e: unknown) => {
    logVideoEvent(t.workspace, t.slug, { level: "error", source: "render", message: `Rendering frame ${frame} failed: ${errText(e)}` });
    throw new VideoToolError(`Rendering frame ${frame} of "${comp.id}" failed: ${errText(e)}`);
  });
  const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path, scope: null });
  return {
    text: `Frame ${frame} of "${comp.id}" (${formatTimecode(frame, comp.fps)}), rendered by Remotion from the saved timeline (exactly as an export has it)${why}: ${path}`,
    image: { data: img.base64, mediaType: img.mediaType },
    thumbnail: path,
  };
}
