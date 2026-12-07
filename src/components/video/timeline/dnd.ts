import type { Clip } from "@/lib/video/timelineSchema";

/** Drag data type for a media-bin asset. Payload: JSON `{ "assetId": string }`. */
export const VIDEO_ASSET_MIME = "application/x-nyxs-video-asset";

/** Drag data type for a ready-made clip (text preset, shape…). Payload: JSON of a `Clip`; its
 *  `id` and `from` are replaced where it is dropped. */
export const VIDEO_CLIP_MIME = "application/x-nyxs-video-clip";

/** Call from a media-bin item's `onDragStart`. */
export function setAssetDragData(dt: DataTransfer, assetId: string): void {
  dt.setData(VIDEO_ASSET_MIME, JSON.stringify({ assetId }));
  dt.effectAllowed = "copy";
}

export function setClipDragData(dt: DataTransfer, clip: Clip): void {
  dt.setData(VIDEO_CLIP_MIME, JSON.stringify(clip));
  dt.effectAllowed = "copy";
}

/** Drag data type for a library sound (an effect or a music mood), made where it lands.
 *  Payload: JSON `{ "type": "sfx", "kind" } | { "type": "music", "mood" }`. */
export const VIDEO_SOUND_MIME = "application/x-nyxs-video-sound";

export function setSoundDragData(dt: DataTransfer, sound: { type: "sfx"; kind: string } | { type: "music"; mood: string }): void {
  dt.setData(VIDEO_SOUND_MIME, JSON.stringify(sound));
  dt.effectAllowed = "copy";
}

/** Drag data type for a camera move, dropped on a clip. Payload: JSON `{ "preset" }`. */
export const VIDEO_MOTION_MIME = "application/x-nyxs-video-motion";

export function setMotionDragData(dt: DataTransfer, preset: string): void {
  dt.setData(VIDEO_MOTION_MIME, JSON.stringify({ preset }));
  dt.effectAllowed = "copy";
}

/** Drag data type for a Transitions tab card, dropped on the clip coming in. Payload: JSON `{ "kind" }`, the card id. */
export const VIDEO_TRANSITION_MIME = "application/x-nyxs-video-transition";

export function setTransitionDragData(dt: DataTransfer, kind: string): void {
  dt.setData(VIDEO_TRANSITION_MIME, JSON.stringify({ kind }));
  dt.effectAllowed = "copy";
}

/** Drag data type for a caption style, dropped on a clip or anywhere. Payload: JSON `{ "style" }`. */
export const VIDEO_CAPTION_STYLE_MIME = "application/x-nyxs-video-caption-style";

export function setCaptionStyleDragData(dt: DataTransfer, style: string): void {
  dt.setData(VIDEO_CAPTION_STYLE_MIME, JSON.stringify({ style }));
  dt.effectAllowed = "copy";
}

/** Drag data type for a colour style, dropped on a video or image clip. Payload: JSON `{ "style" }`. */
export const VIDEO_COLOR_MIME = "application/x-nyxs-video-color";

export function setColorDragData(dt: DataTransfer, style: string): void {
  dt.setData(VIDEO_COLOR_MIME, JSON.stringify({ style }));
  dt.effectAllowed = "copy";
}

export function hasTimelineDragData(dt: DataTransfer): boolean {
  return (
    dt.types.includes(VIDEO_ASSET_MIME) ||
    dt.types.includes(VIDEO_CLIP_MIME) ||
    dt.types.includes(VIDEO_SOUND_MIME) ||
    dt.types.includes(VIDEO_MOTION_MIME) ||
    dt.types.includes(VIDEO_TRANSITION_MIME) ||
    dt.types.includes(VIDEO_CAPTION_STYLE_MIME) ||
    dt.types.includes(VIDEO_COLOR_MIME)
  );
}
