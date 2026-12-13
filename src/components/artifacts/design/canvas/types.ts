// The canvas's gestures, what they draw on the way, and the events that reach the editor.

import type { PlacedBox } from "@/lib/artifacts/design/pieceSpace";
import type { Rect } from "@/lib/artifacts/design/boardBridge";
import type { Box, SnapGuide } from "@/lib/artifacts/design/geometry";
import type { ArtboardItem, CanvasItem } from "@/lib/artifacts/design/model";
import type { View } from "@/lib/artifacts/design/viewport";
import type { Anchor } from "@/lib/artifacts/design/vector";

export type Handle = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

export type Gesture =
  | { kind: "pan"; sx: number; sy: number; view: View; moved: boolean; menu?: { x: number; y: number }; tap?: boolean }
  /** Two fingers: zoom around their middle and move with it. */
  | { kind: "pinch"; view: View; mid: { x: number; y: number }; dist: number }
  | { kind: "marquee"; x0: number; y0: number; base: string[]; prev: string[]; started: boolean; sx: number; sy: number; inside?: { board: string; box: Box } }
  | { kind: "move"; ids: string[]; sx: number; sy: number; started: boolean; alt: boolean; orig: Map<string, { x: number; y: number }> }
  | { kind: "resize"; ids: string[]; handle: Handle; box: Box; orig: CanvasItem[]; started: boolean }
  | { kind: "rotate"; id: string; cx: number; cy: number; a0: number; r0: number; started: boolean }
  | { kind: "lineEnd"; id: string; end: "start" | "end"; started: boolean }
  | { kind: "create"; x0: number; y0: number; sx: number; sy: number; board: ArtboardItem | null }
  /** `minSq`: the squared screen distance a new point needs (×4 each time the points are halved). */
  | { kind: "pen"; pts: [number, number][]; board: ArtboardItem | null; last: [number, number]; minSq: number }
  | { kind: "comment"; x0: number; y0: number; sx: number; sy: number }
  | {
      kind: "elResize";
      board: string;
      id: string;
      handle: Handle;
      rect: Rect;
      sx: number;
      sy: number;
      /** How it was written before (put back on Esc) and, when it's positioned, where it sat. */
      before: Record<string, string | null>;
      at: { left: number; top: number } | null;
    }
  /** `from`: the stroke as it was when `orig` was read. */
  | { kind: "vecPoint"; i: number; sx: number; sy: number; orig: Anchor[]; from: PlacedBox; started: boolean; pull?: boolean }
  | { kind: "vecHandle"; i: number; which: "in" | "out"; started: boolean; alone?: boolean }
  | { kind: "crop"; handle: Handle; sx: number; sy: number; inset: Inset };

export interface Ghost {
  marquee?: Box;
  box?: Box;
  /** The box is drawn over an artboard: the piece goes into its page. */
  onBoard?: boolean;
  /** Next to the pointer while moving pieces: whether letting go copies them (Alt) or moves them. */
  tag?: { x: number; y: number; copy: boolean };
  /** Where a note would land under the Note tool. */
  note?: { x: number; y: number };
  line?: { x0: number; y0: number; x1: number; y1: number };
  pen?: string;
  guides?: SnapGuide[];
  label?: { text: string; x: number; y: number };
  comment?: Box;
  /** Where an area comment's drag started. */
  commentFrom?: { x: number; y: number };
}

/** The longest a comment can be (the draft stays so it can be cut down). */

/** An element dropped out of its artboard (the engine's `elementDrop`), in screen points. */
export interface ElementDrop {
  board: string;
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  copy: boolean;
  html: string;
  /** The same element with its looks written on it, for another artboard. */
  styled?: string;
  label: string;
  elId: string;
}

export interface KeyLike {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  code: string;
  repeat: boolean;
  prevent: () => void;
  /** A key pressed in the editor's own page (not forwarded from an artboard's). */
  native?: boolean;
}

export type Inset = [number, number, number, number];
