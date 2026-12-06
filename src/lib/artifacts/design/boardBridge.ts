// Talks to the editor's engine inside an artboard's page (agent/artifact_editor.js): requests with
// a reply, and the events it sends (hover, selection, the element menu, size, edits).

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ElementInfo {
  id: string;
  tag: string;
  kind: string;
  text: string;
  /** A text element's whole text (empty for one holding other elements). */
  fullText: string;
  inline: string;
  attrs: Record<string, string>;
  elementId: string;
  href: string;
  /** The link it is in opens in a new tab. */
  linkNewTab?: boolean;
  hasText: boolean;
  /** The color the text is read on (its ancestors' fills mixed down), or null when it can't be
   *  told (a picture, filter, opacity or something drawn between); no contrast is shown then. */
  behind?: string | null;
  /** Its text is written by the page's script: formatting it is off. */
  bound?: boolean;
  /** A box whose only content is a text further in: that text is edited by selecting it. */
  textInside?: boolean;
  locked: boolean;
  rect: Rect;
  computed: Record<string, string>;
  inherited: { tag: string; color: string; fontFamily: string; fontSize: string } | null;
  path: { id: string; tag: string; kind: string; text: string }[];
  parentDisplay: string;
  parentDirection: string;
  index: number;
  siblings: number;
  children: number;
  /** Where it sits under <body> (tag and index per level), to find it in the saved page. */
  sig?: string;
  /** Added by the editor (inserted, pasted, duplicated), not by the page's scripts. */
  made?: boolean;
}

export interface LayerNode {
  id: string;
  tag: string;
  kind: string;
  text: string;
  name: string;
  href: string;
  locked: boolean;
  hidden: boolean;
  children: LayerNode[];
}

export interface AreaInfo {
  part: string;
  total: number;
  elements: { id: string; tag: string; text: string; html: string }[];
}

export interface PointInfo {
  id: string;
  tag: string;
  kind: string;
  text: string;
  rect: Rect;
  html: string;
}

export interface ColorUse {
  value: string;
  uses: number;
  roles: Record<string, number>;
}

export type PageEvent =
  | { type: "ready"; title: string; size: { w: number; h: number } }
  | { type: "size"; w: number; h: number }
  | { type: "hover"; id: string | null; rect: Rect | null; label?: string }
  | { type: "selected"; info: ElementInfo | null; board?: boolean; shift?: boolean; /** Others chosen with Shift+click. */ extra?: ElementInfo[] }
  | { type: "contextmenu"; id: string | null; x: number; y: number; href?: string }
  | { type: "changed"; key?: string }
  | { type: "focus"; shift?: boolean }
  | { type: "editing"; on: boolean }
  | { type: "boardDrag"; phase: "move" | "end"; dx?: number; dy?: number }
  /** An element of the page is being dragged (Escape in the editor sends it back). */
  /** `ghost`: the element with its looks written on it, drawn while it's carried out. */
  | { type: "elementDrag"; on: boolean; w?: number; h?: number; ox?: number; oy?: number; copy?: boolean; ghost?: string }
  /** An element dragged past the artboard's edge (frame points), or `back` inside it. */
  | { type: "elementOut"; back?: boolean; x: number; y: number; w: number; h: number; ox: number; oy: number; copy: boolean }
  /** …and dropped there: the editor places it and, for a move, asks for it to go. */
  | { type: "elementDrop"; id: string; x: number; y: number; w: number; h: number; ox: number; oy: number; copy: boolean; html: string; styled?: string; label: string }
  | { type: "dblclick"; board?: boolean; image?: boolean; component?: string; /** A drawing of one path, to edit its points. */ vector?: string }
  | { type: "wheel"; dx: number; dy: number; mode?: number; ctrl: boolean; x: number; y: number }
  | { type: "key"; key: string; ctrl: boolean; shift: boolean; alt: boolean; code?: string }
  | { type: "keyup"; key: string }
  /** The page's script errors so far (agent/artifact_errors.js). */
  | { type: "errors"; list: string[] }
  /** A link in a played prototype to another screen (its href, as written). */
  | { type: "navigate"; href: string }
  /** Files dropped on the artboard, at a point of its page. */
  | { type: "drop"; files: File[]; x: number; y: number };

const PAGE = "nyxs-design-page";
const EDITOR = "nyxs-design";

let seq = 0;
const waiting = new Map<number, (v: unknown) => void>();

/** Sends a command to an artboard's engine and waits for its answer (null after 4 s). */
export function ask<T = unknown>(frame: HTMLIFrameElement | null | undefined, cmd: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const win = frame?.contentWindow;
  if (!win) return Promise.resolve(null);
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve(null);
    }, 4000);
    waiting.set(id, (v) => {
      clearTimeout(timer);
      resolve(v as T);
    });
    win.postMessage({ source: EDITOR, id, cmd, ...args }, "*");
  });
}

type Listener = (source: Window, event: PageEvent) => void;
const listeners = new Set<Listener>();
let installed = false;

function install(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("message", (e) => {
    const m = e.data as { source?: string; type?: string; id?: number; result?: unknown } | null;
    if (!m || m.source !== PAGE || !e.source) return;
    if (m.type === "reply" && typeof m.id === "number") {
      waiting.get(m.id)?.(m.result);
      waiting.delete(m.id);
      return;
    }
    listeners.forEach((l) => l(e.source as Window, m as unknown as PageEvent));
  });
}

/** Listens to every artboard's events; `source` tells which page sent one. */
export function onPageEvent(fn: Listener): () => void {
  install();
  listeners.add(fn);
  return () => listeners.delete(fn);
}
