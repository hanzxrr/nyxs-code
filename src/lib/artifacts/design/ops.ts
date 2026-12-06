// The edits of a design document, as pure functions (one undo step each in the editor): adding,
// moving, styling and removing the pieces on a page, their order, groups and flips; the pages;
// the comments, with their offsets, limits and the pieces each one applies to.

import {
  ARTBOARD_H,
  ARTBOARD_W,
  boxOf,
  MAX_PAGES,
  newId,
  nextBoardName,
  nextBoardSpot,
  nextPageName,
  type ArtboardItem,
  type CanvasItem,
  type DesignComment,
  type DesignDoc,
  type NoteItem,
  type Page,
  type ShapeItem,
} from "./model";

export const pageOf = (doc: DesignDoc, pageId: string): Page | undefined => doc.pages.find((p) => p.id === pageId);

export function mapItems(doc: DesignDoc, pageId: string, fn: (items: CanvasItem[]) => CanvasItem[]): DesignDoc {
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? { ...p, items: fn(p.items) } : p)) };
}

export function patchItems(doc: DesignDoc, pageId: string, ids: readonly string[], patch: (i: CanvasItem) => CanvasItem): DesignDoc {
  const set = new Set(ids);
  return mapItems(doc, pageId, (items) => items.map((i) => (set.has(i.id) ? patch(i) : i)));
}

export const addItems = (doc: DesignDoc, pageId: string, add: CanvasItem[]) => mapItems(doc, pageId, (items) => [...items, ...add]);

export function removeItems(doc: DesignDoc, pageId: string, ids: readonly string[]): DesignDoc {
  const set = new Set(ids);
  const next = mapItems(doc, pageId, (items) => items.filter((i) => !set.has(i.id)));
  return { ...next, comments: next.comments.filter((c) => !c.boardId || !set.has(c.boardId)), ...(doc.cover && set.has(doc.cover) ? { cover: undefined } : {}) };
}

/** The ids a click on `id` selects: the item, or every member of its outermost group. */
export function groupOf(items: CanvasItem[], id: string): string[] {
  const item = items.find((i) => i.id === id);
  const g = item?.groups?.[0];
  if (!g) return [id];
  return items.filter((i) => i.groups?.[0] === g).map((i) => i.id);
}

/** A copy of items with new ids, moved by (dx, dy); groups get new ids too. */
export function cloneItems(items: CanvasItem[], dx: number, dy: number): CanvasItem[] {
  const groupIds = new Map<string, string>();
  const regroup = (g: string) => {
    if (!groupIds.has(g)) groupIds.set(g, newId("g"));
    return groupIds.get(g)!;
  };
  // A copy is never locked, sits on whole pixels, and an artboard keeps whether it
  // was made by hand rather than becoming hand-made.
  return items.map((i) => {
    const copy = { ...structuredClone(i), id: i.kind === "artboard" ? newId("board") : newId(i.kind), x: Math.round(i.x + dx), y: Math.round(i.y + dy) };
    delete copy.locked;
    return { ...copy, ...(i.groups ? { groups: i.groups.map(regroup) } : {}), ...(i.kind === "artboard" ? { source: "board" as const } : {}) } as CanvasItem;
  });
}

export interface Duplicated {
  doc: DesignDoc;
  ids: string[];
  /** Artboards whose page must be copied: from the original's board to the copy's. */
  boards: { from: string; to: string }[];
}

/** Duplicates items (Ctrl+D): objects 16 px down and right, artboards to the right of the rest
 *  with their titles numbered on. */
export function duplicateItems(doc: DesignDoc, pageId: string, ids: readonly string[]): Duplicated {
  const page = pageOf(doc, pageId);
  if (!page) return { doc, ids: [], boards: [] };
  const picked = page.items.filter((i) => ids.includes(i.id));
  return pasteItems(doc, pageId, picked, { dx: 16, dy: 16 });
}

/** Puts copies of items on a page: objects moved by (dx, dy), or centred on `at`; artboards to
 *  the right of the page's others. */
export function pasteItems(doc: DesignDoc, pageId: string, items: CanvasItem[], place: { dx: number; dy: number } | { at: { x: number; y: number } }): Duplicated {
  const page = pageOf(doc, pageId);
  if (!page || !items.length) return { doc, ids: [], boards: [] };
  let dx = 0;
  let dy = 0;
  if ("at" in place) {
    const b = boxesBounds(items.filter((i) => i.kind !== "artboard"));
    if (b) {
      dx = place.at.x - (b.x + b.w / 2);
      dy = place.at.y - (b.y + b.h / 2);
    }
  } else {
    dx = place.dx;
    dy = place.dy;
  }
  const objects = cloneItems(
    items.filter((i) => i.kind !== "artboard"),
    dx,
    dy,
  );
  const boards: { from: string; to: string }[] = [];
  let titled = doc;
  const boardCopies: CanvasItem[] = [];
  for (const b of items.filter((i): i is ArtboardItem => i.kind === "artboard")) {
    const spot = nextBoardSpot([...page.items, ...boardCopies]);
    const copy = { ...cloneItems([b], 0, 0)[0], x: spot.x, y: b.y } as ArtboardItem;
    copy.title = copyTitle(titled, b.title);
    titled = addItems(titled, pageId, [copy]);
    boards.push({ from: b.id, to: copy.id });
    boardCopies.push(copy);
  }
  const added = [...boardCopies, ...objects];
  return { doc: addItems(doc, pageId, added), ids: added.map((i) => i.id), boards };
}

function copyTitle(doc: DesignDoc, title: string): string {
  const titles = new Set(doc.pages.flatMap((p) => p.items.filter((i): i is ArtboardItem => i.kind === "artboard").map((i) => i.title)));
  if (!titles.has(title)) return title;
  const base = title.replace(/ \d+$/, "");
  for (let n = 2; ; n++) if (!titles.has(`${base} ${n}`)) return `${base} ${n}`;
}

function boxesBounds(items: CanvasItem[]) {
  if (!items.length) return null;
  const boxes = items.map(boxOf);
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

export function moveItems(doc: DesignDoc, pageId: string, ids: readonly string[], dx: number, dy: number): DesignDoc {
  if (!dx && !dy) return doc;
  return patchItems(doc, pageId, ids, (i) => (i.locked ? i : { ...i, x: Math.round((i.x + dx) * 10) / 10, y: Math.round((i.y + dy) * 10) / 10 }));
}

export type Order = "front" | "back" | "forward" | "backward";

/** Changes the stacking order of items (the page's list is drawn first to last). */
export function reorderItems(doc: DesignDoc, pageId: string, ids: readonly string[], order: Order): DesignDoc {
  const set = new Set(ids);
  return mapItems(doc, pageId, (items) => {
    const picked = items.filter((i) => set.has(i.id));
    const rest = items.filter((i) => !set.has(i.id));
    if (order === "front") return [...rest, ...picked];
    if (order === "back") return [...picked, ...rest];
    const next = [...items];
    const idx = next.map((i, n) => (set.has(i.id) ? n : -1)).filter((n) => n >= 0);
    if (order === "forward") {
      for (const n of idx.reverse()) if (n + 1 < next.length && !set.has(next[n + 1].id)) [next[n], next[n + 1]] = [next[n + 1], next[n]];
    } else {
      for (const n of idx) if (n > 0 && !set.has(next[n - 1].id)) [next[n], next[n - 1]] = [next[n - 1], next[n]];
    }
    return next;
  });
}

/** Whether items are already first or last in the stacking order. */
export function orderEdge(items: CanvasItem[], ids: readonly string[]): { front: boolean; back: boolean } {
  const set = new Set(ids);
  const n = ids.length;
  return {
    front: items.slice(-n).every((i) => set.has(i.id)),
    back: items.slice(0, n).every((i) => set.has(i.id)),
  };
}

/** Groups loose pieces (never artboards): they then select and move together. */
export function groupItems(doc: DesignDoc, pageId: string, ids: readonly string[]): DesignDoc {
  const g = newId("g");
  return patchItems(doc, pageId, ids, (i) => (i.kind === "artboard" ? i : { ...i, groups: [g, ...(i.groups ?? [])] }));
}

/** Takes items out of their outermost group. */
export function ungroupItems(doc: DesignDoc, pageId: string, ids: readonly string[]): DesignDoc {
  return patchItems(doc, pageId, ids, (i) => {
    if (!i.groups?.length) return i;
    const rest = i.groups.slice(1);
    const next = { ...i } as CanvasItem;
    if (rest.length) next.groups = rest;
    else delete next.groups;
    return next;
  });
}

export const canGroup = (items: CanvasItem[]) => items.length >= 2 && items.every((i) => i.kind !== "artboard");
export const canUngroup = (items: CanvasItem[]) => items.some((i) => i.kind !== "artboard" && !!i.groups?.length);

/** Flips shapes, lines and pencil strokes (notes and artboards stay as they are), each in its
 *  own box; several are mirrored across their shared box too. */
export function flipItems(doc: DesignDoc, pageId: string, ids: readonly string[], axis: "h" | "v"): DesignDoc {
  const page = pageOf(doc, pageId);
  if (!page) return doc;
  const picked = page.items.filter((i) => ids.includes(i.id) && i.kind === "shape" && !i.locked);
  const all = boxesBounds(picked);
  if (!all) return doc;
  return patchItems(
    doc,
    pageId,
    picked.map((i) => i.id),
    (raw) => {
      const i = raw as ShapeItem;
      const b = boxOf(i);
      const nx = axis === "h" ? all.x + (all.x + all.w - (b.x + b.w)) : b.x;
      const ny = axis === "v" ? all.y + (all.y + all.h - (b.y + b.h)) : b.y;
      if (i.shape === "line" || i.shape === "arrow") {
        const x2 = i.x2 ?? 0;
        const y2 = i.y2 ?? 0;
        // Mirror both ends inside the line's box, then move the box.
        const sx = axis === "h" ? b.x + b.x + b.w - i.x : i.x;
        const sy = axis === "v" ? b.y + b.y + b.h - i.y : i.y;
        const shiftX = nx - b.x;
        const shiftY = ny - b.y;
        return { ...i, x: sx + shiftX, y: sy + shiftY, x2: axis === "h" ? -x2 : x2, y2: axis === "v" ? -y2 : y2 };
      }
      return { ...i, x: nx, y: ny, ...(axis === "h" ? { flipX: !i.flipX } : { flipY: !i.flipY }) };
    },
  );
}

export const canFlip = (items: CanvasItem[]) => items.some((i) => i.kind === "shape");

/** Why fill and stroke can't swap on these pieces, or null when they can (rectangles and ovals). */
export function swapBlocker(items: CanvasItem[]): "kind" | "same" | null {
  const shapes = items.filter((i): i is ShapeItem => i.kind === "shape" && (i.shape === "rect" || i.shape === "oval"));
  if (!shapes.length) return "kind";
  if (shapes.every((s) => s.css?.background === "transparent" && !s.css?.["border-style"])) return "same";
  return null;
}

/** Swaps a rectangle's or oval's fill and outline: a filled shape becomes an outline of the
 *  fill's color, and back. */
export function swapFillStroke(doc: DesignDoc, pageId: string, ids: readonly string[], fillColor: (s: ShapeItem) => string): DesignDoc {
  return patchItems(doc, pageId, ids, (raw) => {
    if (raw.kind !== "shape" || (raw.shape !== "rect" && raw.shape !== "oval") || raw.locked) return raw;
    const css = { ...(raw.css ?? {}) };
    const fill = css.background === "transparent" ? null : css.background ?? fillColor(raw);
    const stroke = css["border-style"] && css["border-style"] !== "none" ? css["border-color"] ?? "#141413" : null;
    if (stroke) css.background = stroke;
    else css.background = "transparent";
    if (fill) {
      css["border-style"] = "solid";
      css["border-color"] = fill;
      css["border-width"] = css["border-width"] ?? "2px";
    } else {
      delete css["border-style"];
      delete css["border-color"];
      delete css["border-width"];
    }
    return { ...raw, css };
  });
}

/** Takes the fill off rectangles and ovals (X). */
export function removeFill(doc: DesignDoc, pageId: string, ids: readonly string[]): DesignDoc {
  return patchItems(doc, pageId, ids, (i) => (i.kind === "shape" && (i.shape === "rect" || i.shape === "oval") && !i.locked ? { ...i, css: { ...(i.css ?? {}), background: "transparent" } } : i));
}

export function toggleLock(doc: DesignDoc, pageId: string, ids: readonly string[]): DesignDoc {
  const page = pageOf(doc, pageId);
  const lock = !page?.items.filter((i) => ids.includes(i.id)).every((i) => i.locked);
  return patchItems(doc, pageId, ids, (i) => {
    const next = { ...i };
    if (lock) next.locked = true;
    else delete next.locked;
    return next;
  });
}

export type Align = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** Aligns two or more items to the edge or centre of their shared box (Alt+A/H/D/W/V/S). */
export function alignItems(doc: DesignDoc, pageId: string, ids: readonly string[], align: Align): DesignDoc {
  const page = pageOf(doc, pageId);
  if (!page) return doc;
  const picked = page.items.filter((i) => ids.includes(i.id) && !i.locked);
  const all = boxesBounds(picked);
  if (!all || picked.length < 2) return doc;
  return patchItems(
    doc,
    pageId,
    picked.map((i) => i.id),
    (i) => {
      const b = boxOf(i);
      let dx = 0;
      let dy = 0;
      if (align === "left") dx = all.x - b.x;
      if (align === "right") dx = all.x + all.w - (b.x + b.w);
      if (align === "hcenter") dx = all.x + all.w / 2 - (b.x + b.w / 2);
      if (align === "top") dy = all.y - b.y;
      if (align === "bottom") dy = all.y + all.h - (b.y + b.h);
      if (align === "vcenter") dy = all.y + all.h / 2 - (b.y + b.h / 2);
      return { ...i, x: i.x + dx, y: i.y + dy };
    },
  );
}

/** The style of a piece, for Copy / Paste properties. */
export type PieceStyle = Partial<Pick<NoteItem, "size" | "bold" | "italic" | "color" | "fill" | "list" | "style">> & { css?: Record<string, string> };

export function styleOf(i: CanvasItem): PieceStyle | null {
  if (i.kind === "note") return { size: i.size, bold: i.bold, italic: i.italic, color: i.color, fill: i.fill, list: i.list };
  if (i.kind === "shape") return { color: i.color, css: i.css ? { ...i.css } : undefined };
  return { css: { radius: JSON.stringify(i.radius ?? 0) } };
}

/** A copied artboard radius back: a number, or four (one per corner). */
function readRadius(text: string): ArtboardItem["radius"] {
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v === "number") return v;
    if (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number")) return v as [number, number, number, number];
  } catch {
    /* an old copy: a plain number */
  }
  return Number(text) || 0;
}

export function applyStyle(doc: DesignDoc, pageId: string, ids: readonly string[], s: PieceStyle): DesignDoc {
  return patchItems(doc, pageId, ids, (i) => {
    if (i.locked) return i;
    if (i.kind === "note") return { ...i, ...(s.size ? { size: s.size } : {}), bold: s.bold, italic: s.italic, color: s.color ?? i.color, fill: s.fill ?? i.fill, list: s.list };
    if (i.kind === "shape") return { ...i, color: s.color ?? i.color, css: s.css ? { ...s.css } : i.css };
    if (i.kind === "artboard" && s.css?.radius !== undefined) return { ...i, radius: readRadius(s.css.radius) };
    return i;
  });
}

// Pages

/** Adds a page at the end with an empty artboard on it; null at the limit. */
export function addPage(doc: DesignDoc): { doc: DesignDoc; pageId: string; boardId: string } | null {
  if (doc.pages.length >= MAX_PAGES) return null;
  let n = 1;
  while (doc.pages.some((p) => p.id === `page-${n}`)) n++;
  const pageId = `page-${n}`;
  const boardId = newId("board");
  const board: ArtboardItem = { kind: "artboard", id: boardId, source: "board", title: nextBoardName(doc), x: 0, y: 0, w: ARTBOARD_W, h: ARTBOARD_H, print: "fixed", handmade: true };
  return { doc: { ...doc, pages: [...doc.pages, { id: pageId, name: nextPageName(doc.pages), items: [board] }] }, pageId, boardId };
}

export function renamePage(doc: DesignDoc, pageId: string, name: string): DesignDoc {
  const clean = name.trim().slice(0, 120);
  // The same name changes nothing: no undo step for it.
  if (!clean || doc.pages.find((p) => p.id === pageId)?.name === clean) return doc;
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? { ...p, name: clean } : p)) };
}

export function movePage(doc: DesignDoc, pageId: string, dir: -1 | 1): DesignDoc {
  const i = doc.pages.findIndex((p) => p.id === pageId);
  return i < 0 ? doc : movePageTo(doc, pageId, i + dir);
}

/** Puts a page at a place in the list. */
export function movePageTo(doc: DesignDoc, pageId: string, to: number): DesignDoc {
  const i = doc.pages.findIndex((p) => p.id === pageId);
  if (i < 0 || to < 0 || to >= doc.pages.length || to === i) return doc;
  const pages = doc.pages.filter((p) => p.id !== pageId);
  pages.splice(to, 0, doc.pages[i]);
  return { ...doc, pages };
}

/** Deletes a page with what's on it, never the last one; returns the page to show next. */
export function deletePage(doc: DesignDoc, pageId: string): { doc: DesignDoc; next: string } | null {
  if (doc.pages.length < 2) return null;
  const i = doc.pages.findIndex((p) => p.id === pageId);
  if (i < 0) return null;
  const pages = doc.pages.filter((p) => p.id !== pageId);
  return { doc: { ...doc, pages, comments: doc.comments.filter((c) => c.pageId !== pageId) }, next: pages[Math.max(0, i - 1)].id };
}

// Artboards

/** A new artboard: at a point, or to the right of the others; "Artboard N". */
export function newArtboard(doc: DesignDoc, pageId: string, box?: { x: number; y: number; w?: number; h?: number }): ArtboardItem {
  const page = pageOf(doc, pageId);
  const spot = box ?? nextBoardSpot(page?.items ?? []);
  const clamp = (n: number) => Math.round(Math.min(8000, Math.max(120, n)));
  return {
    kind: "artboard",
    id: newId("board"),
    source: "board",
    title: nextBoardName(doc),
    x: Math.round(spot.x),
    y: Math.round(spot.y),
    w: clamp(box?.w ?? ARTBOARD_W),
    h: clamp(box?.h ?? ARTBOARD_H),
    print: "fixed",
    handmade: true,
  };
}

// Comments

export const MAX_COMMENTS = 200;

/** A comment's text past 4096 bytes (UTF-8) is too long to post. */
export const commentTooLong = (text: string) => new TextEncoder().encode(text).length > 4096;

export function addComment(doc: DesignDoc, c: Omit<DesignComment, "id" | "at" | "replies">): { doc: DesignDoc; id: string } | null {
  if (doc.comments.length >= MAX_COMMENTS) return null;
  const id = newId("c");
  const board = c.boardId ? doc.pages.flatMap((p) => p.items).find((i) => i.id === c.boardId) : undefined;
  const rel = board ? { x: c.x - board.x, y: c.y - board.y } : undefined;
  return { doc: { ...doc, comments: [...doc.comments, { ...c, ...(rel ? { rel } : {}), id, at: Date.now(), replies: [] }] }, id };
}

/** Takes one reply off a thread. */
export function removeReply(doc: DesignDoc, id: string, replyId: string): DesignDoc {
  return { ...doc, comments: doc.comments.map((c) => (c.id === id ? { ...c, replies: c.replies.filter((r) => r.id !== replyId) } : c)) };
}

/** Where a comment's pin is now: on its artboard where it was left (the artboard may have moved
 *  since), else where it was dropped. */
export function commentPoint(doc: DesignDoc, c: DesignComment): { x: number; y: number } {
  const board = c.boardId && c.rel ? doc.pages.flatMap((p) => p.items).find((i) => i.id === c.boardId) : undefined;
  return board && c.rel ? { x: board.x + c.rel.x, y: board.y + c.rel.y } : { x: c.x, y: c.y };
}

/** A comment's pin dragged to another point: it sticks to what's there now (an
 *  artboard, where on it, or the canvas). Area comments stay where they are. */
export function moveComment(doc: DesignDoc, id: string, to: { x: number; y: number; boardId?: string; label?: string; anchor?: string }): DesignDoc {
  const c = doc.comments.find((x) => x.id === id);
  if (!c || c.area) return doc;
  const board = to.boardId ? doc.pages.flatMap((p) => p.items).find((i) => i.id === to.boardId) : undefined;
  const moved: DesignComment = { ...c, x: to.x, y: to.y, boardId: board?.id, label: to.label ?? c.label, anchor: to.anchor ?? c.anchor };
  if (board) moved.rel = { x: to.x - board.x, y: to.y - board.y };
  else delete moved.rel;
  return { ...doc, comments: doc.comments.map((x) => (x.id === id ? moved : x)) };
}

export function patchComment(doc: DesignDoc, id: string, patch: Partial<DesignComment>): DesignDoc {
  return { ...doc, comments: doc.comments.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

export function replyToComment(doc: DesignDoc, id: string, text: string, author: "user" | "agent" = "user"): DesignDoc {
  return { ...doc, comments: doc.comments.map((c) => (c.id === id ? { ...c, resolved: false, replies: [...c.replies, { id: newId("r"), author, text, at: Date.now() }] } : c)) };
}

/** Adds an emoji reaction to a comment, or takes it off when it's there. */
export function toggleReaction(doc: DesignDoc, id: string, emoji: string): DesignDoc {
  return {
    ...doc,
    comments: doc.comments.map((c) => {
      if (c.id !== id) return c;
      const list = c.reactions ?? [];
      return { ...c, reactions: list.includes(emoji) ? list.filter((e) => e !== emoji) : [...list, emoji] };
    }),
  };
}

export const removeComment = (doc: DesignDoc, id: string): DesignDoc => ({ ...doc, comments: doc.comments.filter((c) => c.id !== id) });

/** How many loose pieces (notes, shapes, drawings, pictures) a canvas holds. */
export const MAX_PIECES = 200;

/** Whether `adding` more pieces fit: null when they do, else how many it holds and how many must
 *  go first (for the limit message). */
export function piecesRoom(doc: DesignDoc, adding: number): { held: number; extra: number } | null {
  const held = doc.pages.reduce((n, p) => n + p.items.filter((i) => i.kind !== "artboard").length, 0);
  return held + adding <= MAX_PIECES ? null : { held, extra: held + adding - MAX_PIECES };
}

/** What the editor says of a full canvas. */
export function piecesLimitText(r: { held: number; extra: number }, t: Record<string, string>): string {
  if (r.held >= MAX_PIECES) return t.piecesAtLimit.replace("{max}", String(MAX_PIECES));
  return t.piecesOverLimit.replace("{held}", String(r.held)).replace("{max}", String(MAX_PIECES)).replace("{extra}", String(r.extra));
}
