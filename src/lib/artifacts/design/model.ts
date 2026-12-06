// The design document of an artifact:
// pages; artboards (the artifact's own page, or blank pages made with the Artboard tool); and the
// loose pieces on the canvas (sticky notes, text, shapes, lines, arrows, pencil strokes).
// Saved whole as `design.json` in the artifact's folder
// (agent/artifacts.rs).

export type Tool = "select" | "hand" | "text" | "artboard" | "note" | "pencil" | "shape" | "comment";
export type ShapeKind = "rect" | "oval" | "arrow" | "line";
export type StrokeStyle = "solid" | "dashed" | "dotted";
export type ColorName = "gray" | "red" | "orange" | "green" | "teal" | "blue" | "purple" | "pink";
export type Paint = ColorName | "default";
export type Head = "none" | "filled" | "open";
export type ListKind = "none" | "bullet" | "numbered";

export const COLOR_NAMES: ColorName[] = ["gray", "red", "orange", "green", "teal", "blue", "purple", "pink"];

/** Ink and strokes (text, lines, arrows, pencil). */
export const INK: Record<ColorName, string> = {
  gray: "#73726c",
  red: "#c62828",
  orange: "#a05c00",
  green: "#2e7d32",
  teal: "#3f7566",
  blue: "#2a78d6",
  purple: "#6a64a8",
  pink: "#ad4d72",
};

/** Fills (sticky notes, rectangles, ovals). */
export const FILL: Record<ColorName, string> = {
  gray: "#d9d6d0",
  red: "#f5c6c2",
  orange: "#f8d9b8",
  green: "#cfe5c9",
  teal: "#c4e4e0",
  blue: "#c8daf4",
  purple: "#dccdf1",
  pink: "#f4cadf",
};

export const NOTE_FILL = "#fef3a2";
export const NOTE_INK = "#4a4220";
export const SHAPE_FILL = "#b6b0a7";
export const STROKE = "#8a8378";

/** The text sizes of a note's style menu. */
export const TEXT_SIZES = [
  { key: "s", px: 14 },
  { key: "m", px: 24 },
  { key: "l", px: 40 },
  { key: "xl", px: 72 },
  { key: "xxl", px: 120 },
] as const;

export const PENCIL_WIDTHS = [1, 2, 4, 8] as const;

export const ARTBOARD_W = 800;
export const ARTBOARD_H = 600;
export const MAX_PAGES = 40;
export const MAX_PIECES = 200;
export const MAX_GUIDES = 6;

export const fillOf = (p: Paint) => (p === "default" ? NOTE_FILL : FILL[p]);
/** The ink of a note's text: the default is the note's brown, or the theme's text on free text. */
export const inkOf = (style: "note" | "title1", p: Paint) => (p !== "default" ? INK[p] : style === "note" ? NOTE_INK : "var(--text-100)");
export const shapeFillOf = (p: Paint) => (p === "default" ? SHAPE_FILL : FILL[p]);
export const strokeOf = (p: Paint) => (p === "default" ? STROKE : INK[p]);

/** The dash of a stroke `w` wide. */
export function dashArray(style: StrokeStyle, width: number): string | undefined {
  const w = Math.max(1, Math.min(300, Math.round(width)));
  if (style === "dashed") return `${3 * w} ${3 * w}`;
  if (style === "dotted") return `1 ${2 * w + 1}`;
  return undefined;
}

export interface Guide {
  kind: "columns" | "rows" | "grid";
  count?: number | "auto";
  align?: "stretch" | "start" | "center" | "end";
  size?: number;
  gutter?: number;
  margin?: number;
  offset?: number;
  color?: string;
  hidden?: boolean;
}

interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  locked?: boolean;
  rotate?: number;
  /** Outer to inner group ids (Group / Ungroup). */
  groups?: string[];
}

export interface ArtboardItem extends Placed {
  kind: "artboard";
  /** "main": the artifact's own page; "board": a page of its own (boards/<id>.html). */
  source: "main" | "board";
  title: string;
  /** Flow: one page per Letter/A4 sheet when printed, as tall as its content on the canvas. */
  print?: "flow" | "fixed";
  paper?: "letter" | "a4";
  interactive?: boolean;
  /** An app screen that fills the window (and scrolls) when played or
   *  opened full, instead of showing at its own size. */
  expand?: "fill";
  /** One radius, or one per corner (top left, top right, bottom right, bottom left). */
  radius?: number | [number, number, number, number];
  guides?: Guide[];
  /** Made by hand with the Artboard tool. */
  handmade?: boolean;
  /** A component: other artboards place it by its title with `<dc-import name="…">`. */
  component?: boolean;
  /** A loose piece: an element dragged out of an artboard onto the canvas. It shows no
   *  frame or title and isn't a page of the exports. */
  frameless?: boolean;
}

export interface NoteItem extends Placed {
  kind: "note";
  /** A sticky note, or free text (`title1`, the Text tool's). */
  style: "note" | "title1";
  text: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
  color: Paint;
  fill: Paint;
  list?: ListKind;
  /** The tallest it grows; past it, its text scrolls (24..8000). */
  maxH?: number;
}

export interface ShapeItem extends Placed {
  kind: "shape";
  /** "image" / "video": a picture or video dropped or pasted on the canvas (`src`, `alt`), boxed as
   *  a rectangle. */
  shape: ShapeKind | "pen" | "image" | "video" | "link";
  /** "link": a card that opens another artifact (`nyxs://artifact/…`), with its name and kind
   *  as they were when it was pasted. */
  href?: string;
  title?: string;
  linkKind?: string;
  /** A picture's or video's file (`assets/<name>`, or a data URL) and its alternative text. */
  src?: string;
  alt?: string;
  /** A video's playback, as the Media rows set it: on its own, over and over, with its sound. */
  autoplay?: boolean;
  loop?: boolean;
  sound?: boolean;
  /** A video's cover picture, chosen by hand (an asset); else its first frame shows. */
  cover?: string;
  /** A picture's or video's crop: zoomed in (1..50) around a point of it (x, y in 0..1). */
  crop?: MediaCrop;
  color: Paint;
  /** Overrides (opacity, border, radius, stroke, dash, shadow…). */
  css?: Record<string, string>;
  /** A line or arrow: its end, relative to (x, y). */
  x2?: number;
  y2?: number;
  headStart?: Head;
  headEnd?: Head;
  /** A pencil stroke: its path, relative to the box. */
  d?: string;
  flipX?: boolean;
  flipY?: boolean;
}

export interface MediaCrop {
  zoom: number;
  x: number;
  y: number;
}

export type CanvasItem = ArtboardItem | NoteItem | ShapeItem;

export interface Page {
  id: string;
  name: string;
  items: CanvasItem[];
}

export interface CommentReply {
  id: string;
  author: "user" | "agent";
  text: string;
  at: number;
}

export interface DesignComment {
  id: string;
  pageId: string;
  boardId?: string;
  /** The corner it was dropped at (canvas coordinates) and the area it covers. */
  x: number;
  y: number;
  area?: { x0: number; y0: number; x1: number; y1: number };
  /** Where it is on its artboard (from the artboard's corner), so it moves with it. */
  rel?: { x: number; y: number };
  /** "Hub — interactive (bottom left) · 8 elements". */
  label: string;
  anchor?: string;
  text: string;
  author: "user" | "agent";
  at: number;
  resolved?: boolean;
  sent?: boolean;
  /** Its text was changed after it was posted. */
  edited?: boolean;
  replies: CommentReply[];
  /** The emoji reactions on it (React with…). */
  reactions?: string[];
}

export interface DesignDoc {
  version: 1;
  pages: Page[];
  comments: DesignComment[];
  /** The artboard whose picture is the artifact's thumbnail ("Set as thumbnail"). */
  cover?: string;
  /** Where the design opens: the canvas (on a page, when it has several) or one artboard on
   *  its own, as it was left. */
  launch?: Launch;
}

export type Launch = { view: "canvas"; page?: string } | { view: "focused"; board: string };

export const MAIN_BOARD_ID = "main";

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The first free "Page N". */
/** A new page's name: "Page" and one more than the pages there are, past any
 *  name already taken. */
export function nextPageName(pages: Page[]): string {
  for (let n = pages.length + 1; ; n++) {
    const name = `Page ${n}`;
    if (!pages.some((p) => p.name === name)) return name;
  }
}

/** A new artboard's name: one past the highest "Artboard N" in the document
 *  (a bare "Artboard" counts as 1), so a deleted number isn't used again. */
export function nextBoardName(doc: DesignDoc): string {
  let max = 0;
  for (const p of doc.pages)
    for (const i of p.items) {
      if (i.kind !== "artboard") continue;
      const m = /^Artboard(?: ?(\d+))?$/.exec(i.title);
      if (m) max = Math.max(max, m[1] ? Number(m[1]) : 1);
    }
  return `Artboard ${max + 1}`;
}

/** The height of a note's box for its text: padding and line height follow
 *  the size; free text has no padding. */
export function noteMetrics(size: number, style: "note" | "title1") {
  const lh = Math.min(1.45, Math.max(1.1, 1.45 - (size - 14) * 0.006));
  const px = style === "note" ? Math.round(12 + (size - 14) * 0.2) : 0;
  const py = style === "note" ? Math.round(10 + (size - 14) * 0.11) : 0;
  const tracking = size >= 64 ? "-0.02em" : size >= 36 ? "-0.01em" : "normal";
  return { lh, px, py, tracking, minH: style === "note" ? Math.round(size * 1.45) + 20 : Math.round(size * lh) };
}

/** A new document: one page holding the artifact's own page as its artboard. */
export function defaultDesign(title: string, width = 1440, height = 1024): DesignDoc {
  return {
    version: 1,
    pages: [
      {
        id: "page-1",
        name: "Page 1",
        items: [{ kind: "artboard", id: MAIN_BOARD_ID, source: "main", title, x: 0, y: 0, w: width, h: height, print: "flow", interactive: true }],
      },
    ],
    comments: [],
  };
}

/** A saved document as the app uses it, or null when it isn't one. */
export function normalizeDesign(raw: unknown): DesignDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<DesignDoc>;
  if (!Array.isArray(r.pages) || !r.pages.length) return null;
  const pages = r.pages
    .filter((p): p is Page => !!p && typeof p === "object" && typeof (p as Page).id === "string")
    .map((p) => ({ id: p.id, name: typeof p.name === "string" && p.name ? p.name.slice(0, 120) : "Page", items: Array.isArray(p.items) ? p.items.filter(isItem) : [] }));
  if (!pages.length) return null;
  return {
    version: 1,
    pages,
    comments: Array.isArray(r.comments) ? r.comments.filter((c) => c && typeof c === "object" && typeof c.id === "string") : [],
    ...(typeof r.cover === "string" ? { cover: r.cover } : {}),
    ...(launchOf(r.launch) ? { launch: launchOf(r.launch) } : {}),
  };
}

function launchOf(v: unknown): Launch | undefined {
  if (!v || typeof v !== "object") return undefined;
  const l = v as Partial<{ view: string; page: unknown; board: unknown }>;
  if (l.view === "focused" && typeof l.board === "string") return { view: "focused", board: l.board };
  if (l.view === "canvas") return typeof l.page === "string" ? { view: "canvas", page: l.page } : { view: "canvas" };
  return undefined;
}

function isItem(v: unknown): v is CanvasItem {
  if (!v || typeof v !== "object") return false;
  const i = v as CanvasItem;
  return typeof i.id === "string" && ["artboard", "note", "shape"].includes(i.kind) && [i.x, i.y, i.w, i.h].every((n) => typeof n === "number" && Number.isFinite(n));
}

/** An item's box on the canvas; a line or arrow spans its two ends. */
export function boxOf(i: CanvasItem): { x: number; y: number; w: number; h: number } {
  if (i.kind === "shape" && (i.shape === "line" || i.shape === "arrow")) {
    const x2 = i.x + (i.x2 ?? 0);
    const y2 = i.y + (i.y2 ?? 0);
    return { x: Math.min(i.x, x2), y: Math.min(i.y, y2), w: Math.abs(x2 - i.x), h: Math.abs(y2 - i.y) };
  }
  return { x: i.x, y: i.y, w: i.w, h: i.h };
}

/** The bounding box of items (for Fit and the exports). */
export function boundsOf(items: CanvasItem[]): { x: number; y: number; w: number; h: number } | null {
  if (!items.length) return null;
  const boxes = items.map(boxOf);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Where a new artboard goes: right of the rightmost, 80 px apart, at the top. */
export function nextBoardSpot(items: CanvasItem[]): { x: number; y: number } {
  const boards = items.filter((i) => i.kind === "artboard");
  if (!boards.length) return { x: 0, y: 0 };
  return { x: Math.max(...boards.map((b) => b.x + b.w)) + 80, y: Math.min(...boards.map((b) => b.y)) };
}

/** A blank artboard's page (white body, no margin). */
export const BLANK_BOARD_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>html, body { margin: 0; height: 100%; } body { background: #ffffff; }</style></head>
<body>
</body>
</html>
`;

/** An artboard's radius as CSS ("12px", or "8px 8px 0px 0px" per corner). */
export function radiusCss(r: ArtboardItem["radius"]): string | undefined {
  if (r === undefined) return undefined;
  return Array.isArray(r) ? r.map((v) => `${v}px`).join(" ") : r ? `${r}px` : undefined;
}

/** An artboard's radius per corner, in CSS order. */
export function radiusCorners(r: ArtboardItem["radius"]): [number, number, number, number] {
  return Array.isArray(r) ? r : [r ?? 0, r ?? 0, r ?? 0, r ?? 0];
}
