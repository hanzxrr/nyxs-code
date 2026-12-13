// The canvas's fixed sizes, cursors and keys, and the panels it remembers open.

import type { Box } from "@/lib/artifacts/design/geometry";
import type { ShapeKind, Tool } from "@/lib/artifacts/design/model";
import { fitView, type View } from "@/lib/artifacts/design/viewport";

export const HANDLE = 12;
export const DRAG_PX = 4;
export const PROPS_KEY = "design/props-open";
export const GUIDES_KEY = "design/guides";
export const TOOL_KEYS: Record<string, Tool | ShapeKind> = { v: "select", h: "hand", t: "text", a: "artboard", n: "note", p: "pencil", r: "rect", o: "oval", l: "line" };

export function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

export function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* storage off */
  }
}

/** Fit, in the band between the top bars and the tool bar (52 px and 60 px of the canvas). */
/** A touch screen (or pen) is the main pointer: the grips get a finger-sized area. */
export function coarsePointer(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

/** How many page files a canvas holds (one per artboard). */
export const MAX_BOARD_FILES = 512;

export function fitBetweenBars(b: Box, size: { w: number; h: number }): View {
  const top = 52;
  const bottom = 60;
  const v = fitView(b, size.w, Math.max(100, size.h - top - bottom));
  return { ...v, y: v.y + top };
}

export const PENCIL_CURSOR = `url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><path d="M2 14l1-4 8-8a2.1 2.1 0 0 1 3 3l-8 8-4 1z" fill="%23333" stroke="%23fff" stroke-width="1"/></svg>') 1 15, crosshair`;
export const COMMENT_CURSOR = `url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M 2 26 L 2 14 A 12 12 0 1 1 14 26 Z" fill="%23000" stroke="%23fff" stroke-width="2"/></svg>') 2 26, crosshair`;

/** The components' color, on their selection ring. */
export const COMPONENT_COLOR = "#785ee8";
