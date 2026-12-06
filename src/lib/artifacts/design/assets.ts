// Pictures dropped or pasted into a design, as Claude's: saved next to the artifact
// (`assets/<name>`, agent/artifacts.rs serves them) and placed on the canvas or in an artboard.

import { invoke } from "@/lib/ipc";
import { PREVIEW_ORIGIN } from "@/lib/previewWebview";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
};

/** At most this many pictures are placed at once, as Claude's. */
export const MAX_PLACED = 6;

const VIDEO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export const isPicture = (f: File) => f.type in EXT;
/** A video file that can go in a design (mp4, webm, mov), as Claude's. */
export const isVideo = (f: File) => f.type in VIDEO_EXT;

/** The address a design's `assets/…` path is served at. */
export const assetUrl = (artifactId: string, src: string) => (/^(data:|https?:)/.test(src) ? src : `${PREVIEW_ORIGIN}/__nyxs/artifact/${encodeURIComponent(artifactId)}/${src}`);

export function readDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Saves a picture beside the artifact; its `src` for the design (`assets/<name>`), or the
 *  picture itself as a data URL outside the app. */
export async function saveAsset(artifactId: string, file: File): Promise<string> {
  const data = await readDataUrl(file);
  if (!isTauri) return data;
  const video = isVideo(file);
  const name = `${video ? "vid" : "img"}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${(video ? VIDEO_EXT[file.type] : EXT[file.type]) ?? "png"}`;
  await invoke("nyxs_artifact_asset_write", { id: artifactId, name, base64: data.slice(data.indexOf(",") + 1) });
  return `assets/${name}`;
}

/** A picture's own size in pixels, or null when it can't be read (some SVGs). */
export function pictureSize(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** A video's own size in pixels, or null when it can't be read. */
export function videoSize(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => resolve(v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => resolve(null);
    v.src = url;
  });
}

/** The box a picture takes on the canvas, as Claude's: its own size scaled to 48–1200 px wide
 *  (no less than 16 high), or 320×240 when its size isn't known. */
export function placedSize(size: { w: number; h: number } | null): { w: number; h: number } {
  if (!size) return { w: 320, h: 240 };
  const w = Math.min(1200, Math.max(48, size.w));
  return { w, h: Math.max(16, Math.round((w * size.h) / size.w)) };
}
