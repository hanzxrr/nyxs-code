import { artifactLink } from "@/lib/artifacts/artifactStore";
import { ask, type ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { designClip, copiedProps, setCopiedProps, setDesignClip } from "@/lib/artifacts/design/clipboard";
import { boardPage, copyBoardPage, createBoardPage, editDesign } from "@/lib/artifacts/design/designStore";
import { BLANK_BOARD_HTML, boxOf, shapeFillOf, type ArtboardItem, type CanvasItem, type DesignDoc, type ShapeItem } from "@/lib/artifacts/design/model";
import {
  alignItems,
  applyStyle,
  canFlip,
  canGroup,
  canUngroup,
  duplicateItems,
  flipItems,
  groupItems,
  moveItems,
  newArtboard,
  pageOf,
  pasteItems,
  removeFill,
  removeItems,
  reorderItems,
  styleOf,
  swapBlocker,
  swapFillStroke,
  toggleLock,
  ungroupItems,
  type Align,
  type Order,
} from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import { keys } from "@/lib/artifacts/design/keys";

/** What's selected: canvas pieces and artboards, or one element inside an artboard. */
/** What is selected: canvas pieces, or an element of an artboard (and the others chosen with it
 *  by Shift+click, `more`). */
export type Selection = { items: string[]; el: { board: string; info: ElementInfo; more?: ElementInfo[] } | null };
export const NOTHING: Selection = { items: [], el: null };

export interface CommandEnv {
  artifactId: string;
  doc: () => DesignDoc | null;
  pageId: () => string;
  sel: () => Selection;
  setSel: (s: Selection) => void;
  toast: (text: string) => void;
  t: Record<string, string>;
  /** The canvas point at the middle of the view, for a paste with nothing selected. */
  viewCenter: () => { x: number; y: number };
}

const frame = frameFor;
let lastNudge = 0;

/** The editor's commands, shared by the shortcuts, the menus, the selection strip and the
 *  inspector, so each does the same thing wherever it's chosen. */
export function createCommands(env: CommandEnv) {
  const { t } = env;
  const page = () => {
    const d = env.doc();
    return d ? pageOf(d, env.pageId()) : undefined;
  };
  const selectedItems = (): CanvasItem[] => {
    const p = page();
    const ids = new Set(env.sel().items);
    return p ? p.items.filter((i) => ids.has(i.id)) : [];
  };
  const unlocked = () => selectedItems().filter((i) => !i.locked);
  const edit = (fn: (d: DesignDoc) => DesignDoc) => editDesign(fn);

  /** The ids of the selected elements: the main one first, then the others chosen with it. */
  const elTargets = () => {
    const el = env.sel().el;
    return el ? [el.info, ...(el.more ?? [])].filter((i) => !i.locked || i === el.info).map((i) => i.id) : [];
  };
  // Actions that act on every selected element at once (the others act on the main one).
  const EACH = new Set(["delete", "duplicate", "lock", "attr", "flip", "swap"]);

  /** Runs an action on the selected element through its artboard's engine. */
  /** Links a Google font into the selected element's artboard, so text set in it shows in it. */
  const loadFont = async (family: string) => {
    const el = env.sel().el;
    if (el) await ask(frame(el.board), "loadFont", { family });
  };

  const elAction = async (name: string, arg?: unknown) => {
    const el = env.sel().el;
    if (!el) return null;
    if (el.more?.length && EACH.has(name)) {
      let last: unknown = null;
      for (const id of elTargets()) last = await ask(frame(el.board), "action", { target: id, name, arg });
      return last;
    }
    return ask(frame(el.board), "action", { target: el.info.id, name, arg });
  };
  const elStyle = (styles: Record<string, string | null>, key = "style") => {
    const el = env.sel().el;
    if (!el) return;
    for (const id of el.more?.length ? elTargets() : [el.info.id]) void ask(frame(el.board), "style", { target: id, styles, key });
  };

  const copy = async (): Promise<boolean> => {
    const el = env.sel().el;
    if (el) {
      const parts: string[] = [];
      for (const id of el.more?.length ? elTargets() : [el.info.id]) {
        const one = await ask<string>(frame(el.board), "action", { target: id, name: "copy" });
        if (typeof one === "string") parts.push(one);
      }
      const html = parts.join("\n");
      if (!html) return false;
      setDesignClip({ kind: "html", html });
      await navigator.clipboard?.writeText(html).catch(() => {});
      return true;
    }
    const items = selectedItems();
    if (!items.length) return false;
    const pages: Record<string, string> = {};
    for (const b of items.filter((i): i is ArtboardItem => i.kind === "artboard")) pages[b.id] = await boardPage(b.source === "main" ? "main" : b.id).catch(() => BLANK_BOARD_HTML);
    setDesignClip({ kind: "items", items: structuredClone(items), pages });
    return true;
  };

  const del = async () => {
    const el = env.sel().el;
    if (el) {
      if (el.info.locked) return;
      const n = el.more?.length ? elTargets().length : 1;
      await elAction("delete");
      env.setSel(NOTHING);
      env.toast(n > 1 ? t.deletedElements.replace("{count}", String(n)) : t.deleted);
      return;
    }
    const items = unlocked();
    if (!items.length) return;
    edit((d) => removeItems(d, env.pageId(), items.map((i) => i.id)));
    env.setSel(NOTHING);
    const one = items.length === 1 ? items[0] : null;
    env.toast(one?.kind === "note" ? t.noteDeleted : one?.kind === "shape" && one.shape === "image" ? t.pictureDeleted : one?.kind === "shape" ? t.shapeDeleted : one?.kind === "artboard" ? t.artboardDeleted.replace("{title}", one.title) : t.deleted);
  };

  /** Paste here: the one copied element at a point of an artboard's page. */
  const pasteAt = async (board: string, at: { x: number; y: number }) => {
    const c = designClip();
    if (c?.kind !== "html") return env.toast(t.nothingToPaste.replace("{shortcut}", keys("shift+cmd+v")));
    await ask(frame(board), "action", { target: "@body", name: "pasteAt", arg: { html: c.html, x: at.x, y: at.y } });
  };

  const paste = async (at?: { x: number; y: number }) => {
    const c = designClip();
    if (!c) {
      env.toast(t.nothingToPaste.replace("{shortcut}", keys("shift+cmd+v")));
      return;
    }
    const el = env.sel().el;
    if (c.kind === "html") {
      if (el) {
        await ask(frame(el.board), "action", { target: el.info.id, name: "paste", arg: c.html });
        return;
      }
      const board = selectedItems().find((i): i is ArtboardItem => i.kind === "artboard");
      if (board) {
        await ask(frame(board.id), "action", { target: "@body", name: "paste", arg: c.html });
        return;
      }
      // Markup pasted on the canvas: a new artboard holding it, as Claude's "New artboard from the paste".
      const d = env.doc();
      if (!d) return;
      const b = newArtboard(d, env.pageId(), at ?? env.viewCenter());
      await createBoardPage(b.id, BLANK_BOARD_HTML.replace("<body>\n", `<body>\n${c.html}\n`));
      edit((doc) => ({ ...doc, pages: doc.pages.map((p) => (p.id === env.pageId() ? { ...p, items: [...p.items, b] } : p)) }));
      env.setSel({ items: [b.id], el: null });
      env.toast(t.newArtboardFromPaste);
      return;
    }
    const d = env.doc();
    if (!d) return;
    const r = pasteItems(d, env.pageId(), c.items, at ? { at } : { dx: 16, dy: 16 });
    for (const { from, to } of r.boards) await createBoardPage(to, c.pages[from] ?? BLANK_BOARD_HTML);
    edit(() => r.doc);
    env.setSel({ items: r.ids, el: null });
    // A second paste lands 16 px further on.
    if (!at) setDesignClip({ ...c, items: c.items.map((i) => ({ ...i, x: i.x + 16, y: i.y + 16 })) });
  };

  const duplicate = async () => {
    const el = env.sel().el;
    if (el) {
      await elAction("duplicate");
      return;
    }
    const d = env.doc();
    if (!d || !selectedItems().length) return;
    const r = duplicateItems(d, env.pageId(), env.sel().items);
    for (const { from, to } of r.boards) {
      const src = selectedItems().find((i) => i.id === from) as ArtboardItem | undefined;
      await copyBoardPage(src?.source === "main" ? "main" : from, to);
    }
    edit(() => r.doc);
    env.setSel({ items: r.ids, el: null });
  };

  const cut = async () => {
    const el = env.sel().el;
    if (el) {
      const html = await elAction("cut");
      if (typeof html === "string") {
        setDesignClip({ kind: "html", html });
        env.setSel(NOTHING);
        env.toast(t.cut);
      }
      return;
    }
    if (selectedItems().some((i) => i.kind === "artboard")) {
      env.toast(t.artboardsCantCut);
      return;
    }
    if (await copy()) {
      const ids = unlocked().map((i) => i.id);
      edit((d) => removeItems(d, env.pageId(), ids));
      env.setSel(NOTHING);
      env.toast(t.cut);
    }
  };

  const lock = async () => {
    if (env.sel().el) {
      await elAction("lock");
      return;
    }
    if (!selectedItems().length) return;
    edit((d) => toggleLock(d, env.pageId(), env.sel().items));
  };

  const copyProps = async () => {
    const el = env.sel().el;
    if (el) {
      const css = await elAction("copyProps");
      if (typeof css === "string") setCopiedProps({ kind: "css", css });
    } else {
      const items = selectedItems();
      if (items.length !== 1) {
        env.toast(t.selectOneToCopyProps);
        return;
      }
      const s = styleOf(items[0]);
      if (s) setCopiedProps({ kind: "piece", style: s });
    }
    env.toast(t.propertiesCopied);
  };

  const pasteProps = async () => {
    const p = copiedProps();
    if (!p) {
      env.toast(t.copyPropsFirst);
      return;
    }
    const el = env.sel().el;
    if (el) {
      await elAction("pasteProps", p.kind === "css" ? p.css : null);
    } else if (p.kind === "piece") {
      edit((d) => applyStyle(d, env.pageId(), env.sel().items, p.style));
    }
    env.toast(t.propertiesPasted);
  };

  const order = async (o: Order) => {
    const el = env.sel().el;
    if (el) {
      await elAction(o === "front" ? "toFront" : o === "back" ? "toBack" : o);
      return;
    }
    if (!unlocked().length) return;
    edit((d) => reorderItems(d, env.pageId(), unlocked().map((i) => i.id), o));
    env.toast(o === "front" ? t.broughtToFront : o === "back" ? t.sentToBack : o === "forward" ? t.broughtForward : t.sentBackward);
  };

  const group = async () => {
    if (env.sel().el) {
      await elAction("group");
      return;
    }
    const items = unlocked();
    if (!canGroup(items)) {
      env.toast(t.groupOnlyObjects);
      return;
    }
    edit((d) => groupItems(d, env.pageId(), items.map((i) => i.id)));
    env.toast(t.grouped);
  };

  const ungroup = async () => {
    if (env.sel().el) {
      if (!(await elAction("ungroup"))) env.toast(t.nothingToUngroup);
      return;
    }
    if (!canUngroup(unlocked())) return;
    edit((d) => ungroupItems(d, env.pageId(), unlocked().map((i) => i.id)));
    env.toast(t.ungrouped);
  };

  const flip = async (axis: "h" | "v") => {
    if (env.sel().el) {
      await elAction(axis === "h" ? "flipH" : "flipV");
      env.toast(axis === "h" ? t.flippedH : t.flippedV);
      return;
    }
    if (!canFlip(unlocked())) return;
    edit((d) => flipItems(d, env.pageId(), env.sel().items, axis));
    env.toast(axis === "h" ? t.flippedH : t.flippedV);
  };

  const swap = async () => {
    if (env.sel().el) {
      await elAction("swapFillStroke");
      env.toast(t.swapped);
      return;
    }
    const why = swapBlocker(unlocked());
    if (why) {
      env.toast(why === "kind" ? t.cantSwapKind : t.swapNoChange);
      return;
    }
    edit((d) => swapFillStroke(d, env.pageId(), env.sel().items, (s: ShapeItem) => shapeFillOf(s.color)));
    env.toast(t.swapped);
  };

  const noFill = async () => {
    if (env.sel().el) {
      await elAction("removeFill");
      return;
    }
    edit((d) => removeFill(d, env.pageId(), env.sel().items));
  };

  const align = async (a: Align) => {
    const el = env.sel().el;
    if (el?.more?.length) {
      // Several elements line up with each other, as Claude's: each placed one moves to the edge
      // (or middle) of the box around them all.
      const all = [el.info, ...el.more];
      const x0 = Math.min(...all.map((i) => i.rect.x));
      const y0 = Math.min(...all.map((i) => i.rect.y));
      const x1 = Math.max(...all.map((i) => i.rect.x + i.rect.w));
      const y1 = Math.max(...all.map((i) => i.rect.y + i.rect.h));
      let moved = 0;
      for (const i of all) {
        if (i.locked || !/absolute|fixed/.test(i.computed.position)) continue;
        const r = i.rect;
        const dx = a === "left" ? x0 - r.x : a === "right" ? x1 - (r.x + r.w) : a === "hcenter" ? (x0 + x1) / 2 - (r.x + r.w / 2) : 0;
        const dy = a === "top" ? y0 - r.y : a === "bottom" ? y1 - (r.y + r.h) : a === "vcenter" ? (y0 + y1) / 2 - (r.y + r.h / 2) : 0;
        if (!dx && !dy) continue;
        const styles: Record<string, string> = {};
        if (dx) styles.left = `${Math.round((parseFloat(i.computed.left) || 0) + dx)}px`;
        if (dy) styles.top = `${Math.round((parseFloat(i.computed.top) || 0) + dy)}px`;
        void ask(frame(el.board), "style", { target: i.id, styles, key: "align" });
        moved++;
      }
      if (!moved && all.some((i) => !/absolute|fixed/.test(i.computed.position))) env.toast(t.alignNeedsPosition);
      return;
    }
    if (el) {
      if (!(await elAction("align", a))) env.toast(t.alignNeedsPosition);
      return;
    }
    edit((d) => alignItems(d, env.pageId(), env.sel().items, a));
  };

  const nudge = async (dx: number, dy: number, reorder = false) => {
    const el = env.sel().el;
    if (el) {
      for (const id of el.more?.length ? elTargets() : [el.info.id]) await ask(frame(el.board), "nudge", { target: id, dx, dy, reorder });
      return;
    }
    const ids = unlocked().map((i) => i.id);
    if (!ids.length) return;
    // Presses this close together are one undo step, as Claude's (1200 ms).
    const now = Date.now();
    const merge = now - lastNudge < 1200;
    lastNudge = now;
    editDesign((d) => moveItems(d, env.pageId(), ids, dx, dy), { merge });
  };

  const copyLink = async (what: { page?: string; board?: string }) => {
    const hash = what.board ? `#artboard-${what.board}` : what.page ? `#page-${what.page}` : "";
    await navigator.clipboard?.writeText(`${artifactLink(env.artifactId)}${hash}`).then(
      () => env.toast(t.linkCopied),
      () => env.toast(t.linkCopyFailed),
    );
  };

  /** The box on the canvas of what's selected (canvas units), for Zoom to selection. */
  const selectionBox = () => {
    const el = env.sel().el;
    if (el) {
      const b = page()?.items.find((i) => i.id === el.board);
      if (!b) return null;
      return { x: b.x + el.info.rect.x, y: b.y + el.info.rect.y, w: el.info.rect.w, h: el.info.rect.h };
    }
    const items = selectedItems();
    if (!items.length) return null;
    const boxes = items.map(boxOf);
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  };

  return { selectedItems, elAction, loadFont, elStyle, copy, cut, paste, pasteAt, del, duplicate, lock, copyProps, pasteProps, order, group, ungroup, flip, swap, noFill, align, nudge, copyLink, selectionBox };
}

export type Commands = ReturnType<typeof createCommands>;
