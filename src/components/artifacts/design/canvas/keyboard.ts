import { ask } from "@/lib/artifacts/design/boardBridge";
import { cancelStep } from "@/lib/artifacts/design/designStore";
import { cropKey, moveCrop, zoomCrop } from "@/lib/artifacts/design/cropKeys";
import { boundsOf, boxOf, type ArtboardItem, type Tool } from "@/lib/artifacts/design/model";
import { designClip } from "@/lib/artifacts/design/clipboard";
import { NO_CROP, panCrop, zoomCrop as zoomMedia } from "@/lib/artifacts/design/mediaCrop";
import { boardFrames, frameFor } from "@/lib/artifacts/design/frames";
import { NOTHING } from "../commands";
import { deleteAnchor, isSmooth, moveAnchor, moveHandle, toggleSmooth, type Anchor } from "@/lib/artifacts/design/vector";
import { isDrawingPart } from "@/lib/artifacts/design/drawingPart";
import { readingOrder } from "../exportDesign";
import type { KeyLike } from "./types";
import { TOOL_KEYS } from "./settings";
import { moveInPiece } from "@/lib/artifacts/design/pieceSpace";
import type { DesignScope } from "./scope";

// Keys: the tools, the selection's commands, zoom and the view.
export function menuFromKeyboard(env: Pick<DesignScope, "vpRef" | "sel" | "boards" | "toScreen" | "setMenu" | "items" | "size" | "view">) {
  const { vpRef, sel, boards, toScreen, setMenu, items, size, view } = env;
  const vp = vpRef.current?.getBoundingClientRect();
  const ox = vp?.left ?? 0;
  const oy = vp?.top ?? 0;
  if (sel.el) {
    const b = boards.find((x) => x.id === sel.el?.board);
    if (!b) return;
    const r = sel.el.info.rect;
    const s = toScreen(b.x + r.x, b.y + r.y);
    return setMenu({ target: { kind: "element", board: b.id, href: sel.el.info.href, at: { x: r.x, y: r.y } }, x: ox + s.x, y: oy + s.y });
  }
  const chosen = items.filter((i) => sel.items.includes(i.id));
  if (chosen.length) {
    const box = boundsOf(chosen) ?? { x: 0, y: 0 };
    const s = toScreen(box.x, box.y);
    const one = chosen.length === 1 && chosen[0].kind === "artboard" ? chosen[0] : null;
    return setMenu({ target: one ? { kind: "board", id: one.id } : { kind: "items" }, x: ox + s.x, y: oy + s.y });
  }
  const at = { x: (size.w / 2 - view.x) / view.zoom, y: (size.h / 2 - view.y) / view.zoom };
  setMenu({ target: { kind: "canvas", at }, x: ox + size.w / 2, y: oy + size.h / 2 });
}

// Esc during a gesture puts things back as they were: a drag, resize or turn
// returns, a marquee gives back the selection, a pan the view, a drawing is dropped.
export function undoGesture(env: Pick<DesignScope, "gestureRef" | "setBusy" | "setGhost" | "setView" | "setSel" | "setCrop">) {
  const { gestureRef, setBusy, setGhost, setView, setSel, setCrop } = env;
  const g = gestureRef.current;
  if (!g) return false;
  gestureRef.current = null;
  setBusy(null);
  setGhost({});
  if (g.kind === "pan") setView(g.view);
  else if (g.kind === "marquee") setSel({ items: g.prev, el: null });
  else if ((g.kind === "move" || g.kind === "resize" || g.kind === "rotate" || g.kind === "lineEnd" || g.kind === "vecPoint" || g.kind === "vecHandle") && g.started) cancelStep();
  else if (g.kind === "crop") setCrop((c) => (c ? { ...c, inset: g.inset } : c));
  else if (g.kind === "elResize") void ask(frameFor(g.board), "style", { target: g.id, styles: g.before, key: "resize" });
  return true;
}

export function canvasKey(k: KeyLike, env: Pick<DesignScope, "heldTyping" | "fullscreen" | "exitFullscreen" | "cycleRegion" | "cancelGesture" | "mediaPiece" | "pieceCrop" | "finishPieceCrop" | "setPieceCropTo" | "elementDragRef" | "keyMenu" | "space" | "setSpace" | "editingText" | "sel" | "editingNote" | "crop" | "finishCrop" | "setCrop" | "flash" | "t" | "vector" | "vectorAnchors" | "vectorItem" | "setVector" | "writeVector" | "setSpoken" | "redo" | "undo" | "toggleInspector" | "expanded" | "mode" | "fit" | "setSingleZoom" | "zoomStep" | "fitAll" | "fitSelection" | "toggleGuides" | "setExpanded" | "setMode" | "boards" | "prototypeScreens" | "screenBoard" | "effectivePage" | "setPageId" | "setScreen" | "playing" | "setPlaying" | "draft" | "setDraft" | "scaling" | "setScaling" | "tool" | "setTool" | "setSel" | "items" | "cmd" | "copyAsPng" | "latestRef" | "oneObject" | "editNote" | "enterVector" | "chooseShape">) {
  const {
    heldTyping, fullscreen, exitFullscreen, cycleRegion, cancelGesture, mediaPiece, pieceCrop, finishPieceCrop, setPieceCropTo, elementDragRef,
    keyMenu, space, setSpace, editingText, sel, editingNote, crop, finishCrop, setCrop, flash, t, vector, vectorAnchors, vectorItem, setVector, writeVector,
    setSpoken, redo, undo, toggleInspector, expanded, mode, fit, setSingleZoom, zoomStep, fitAll, fitSelection, toggleGuides, setExpanded, setMode,
    boards, prototypeScreens, screenBoard, effectivePage, setPageId, setScreen, playing, setPlaying, draft, setDraft, scaling, setScaling, tool,
    setTool, setSel, items, cmd, copyAsPng, latestRef, oneObject, editNote, enterVector, chooseShape,
  } = env;
  if (heldTyping.current !== null && !k.ctrl && !k.alt && [...k.key].length === 1) {
    heldTyping.current += k.key;
    return;
  }
  // Playing full screen, the editor is hidden: Esc brings it back, and its shortcuts (paste,
  // copy, zoom…) wait until then.
  if (fullscreen) {
    if (k.key === "Escape") exitFullscreen();
    else if (k.ctrl) k.prevent();
    return;
  }
  // F6 from a key an artboard passed on (its page had the keyboard).
  if (k.key === "F6" && !k.alt) {
    k.prevent();
    if (!k.repeat) cycleRegion(k.shift ? -1 : 1);
    return;
  }
  const { key, ctrl, shift, alt } = k;
  // A letter of another script (Cyrillic, Greek…) acts as the key it sits on: the shortcuts
  // are letters of the Latin layout.
  const lower = /^\p{L}$/u.test(key) && !/\p{Script=Latin}/u.test(key) && /^Key[A-Z]$/.test(k.code) ? k.code.slice(3).toLowerCase() : key.toLowerCase();
  if (key === "Escape" && cancelGesture()) return;
  // Cropping a picture: Enter or Esc ends it, the arrows move the picture (Shift by 10), + and −
  // zoom it.
  const cropped = mediaPiece(pieceCrop);
  if (cropped) {
    const c0 = cropped.crop ?? NO_CROP;
    if (key === "Enter" || key === "Escape") {
      k.prevent();
      return finishPieceCrop();
    }
    if (key.startsWith("Arrow") && !ctrl) {
      k.prevent();
      const step = shift ? 10 : 1;
      const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
      const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      return setPieceCropTo(panCrop(c0, dx, dy, cropped.w, cropped.h));
    }
    if (!ctrl && (key === "+" || key === "=" || key === "-")) {
      k.prevent();
      return setPieceCropTo(zoomMedia(c0, key === "-" ? 1 / 1.1 : 1.1));
    }
  }
  // Esc while an element of an artboard is dragged puts it back (the artboard does it).
  if (key === "Escape" && elementDragRef.current) {
    void ask(boardFrames.get(elementDragRef.current), "cancelDrag");
    elementDragRef.current = null;
    return;
  }
  // Shift+F10 or the menu key: the right-click menu of what's selected, at it.
  if ((key === "F10" && shift) || key === "ContextMenu") {
    k.prevent();
    return keyMenu();
  }
  // Another key means Space isn't being held for the hand (typed text can lose its release).
  if (key !== " " && space) setSpace(false);
  // A text box in an artboard is open but the keys come here (its toolbar took the focus): Esc
  // or Tab finishes it and keeps it picked, as the notice about it says.
  if (editingText && sel.el && (key === "Escape" || key === "Tab")) {
    k.prevent();
    void ask(frameFor(sel.el.board), "select", { target: sel.el.info.id });
    return;
  }
  if (editingNote || editingText) return;
  if (crop) {
    // The arrows move the picture, plus and minus zoom it; Enter or Esc keep it, Ctrl+Z drops it.
    const act = cropKey(key, { ctrl, alt, shift });
    if (act === "done") return finishCrop();
    if (act === "cancel") {
      k.prevent();
      setCrop(null);
      return flash(t.cropCancelled);
    }
    if (act && "move" in act) {
      k.prevent();
      return setCrop({ ...crop, inset: moveCrop(crop.inset, act.move[0], act.move[1]) });
    }
    if (act && "zoom" in act) {
      k.prevent();
      return setCrop({ ...crop, inset: zoomCrop(crop.inset, crop.rect.w, crop.rect.h, act.zoom) });
    }
    // Any other key ends the crop, keeping it.
    if (!["Shift", "Control", "Alt", "Meta", "Tab", " "].includes(key)) return finishCrop();
    return;
  }
  if (vector && vectorAnchors && vectorItem) {
    const i = Math.min(vector.point, vectorAnchors.length - 1);
    const pointSaid = (a: Anchor, n: number) => t.pointOf.replace("{index}", String(n + 1)).replace("{count}", String(vectorAnchors.length)).replace("{kind}", isSmooth(a) ? t.smooth : t.corner);
    if (key === "Escape") {
      setVector(null);
      flash(t.doneEditingPoints);
      return;
    }
    // Enter on a point turns it between smooth and corner.
    if (key === "Enter" && !shift) {
      if (vector.handle) return;
      const next = toggleSmooth(vectorAnchors, i);
      writeVector(next, false);
      setSpoken(pointSaid(next[i], i));
      return;
    }
    if (key === "Tab") {
      k.prevent();
      // Each point, then its handles, in path order.
      const stops = vectorAnchors.flatMap((a, n): { point: number; handle?: "in" | "out" }[] => [{ point: n },...(["in", "out"] as const).filter((w) => a[w]).map((w) => ({ point: n, handle: w }))]);
      const at = stops.findIndex((x) => x.point === i && x.handle === vector.handle);
      const next = stops[(at + (shift ? -1 : 1) + stops.length) % stops.length];
      setVector({ ...vector, point: next.point, handle: next.handle });
      setSpoken(next.handle ? (next.handle === "in" ? t.handleBefore : t.handleAfter).replace("{index}", String(next.point + 1)) : pointSaid(vectorAnchors[next.point], next.point));
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      if (vectorAnchors.length <= 2 || vector.handle) return;
      writeVector(deleteAnchor(vectorAnchors, i), false);
      setVector({ ...vector, point: Math.max(0, i - 1), handle: undefined });
      flash(t.pointDeleted);
      return;
    }
    if (key.startsWith("Arrow")) {
      k.prevent();
      const step = shift ? 10 : 1;
      // The arrows move it as seen on the canvas, however the stroke is turned.
      const by = moveInPiece(key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0, key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0, vectorItem);
      const hnd = vector.handle ? vectorAnchors[i][vector.handle] : undefined;
      if (vector.handle && hnd) {
        writeVector(moveHandle(vectorAnchors, i, vector.handle, hnd.x + by.x, hnd.y + by.y), false);
        return;
      }
      writeVector(moveAnchor(vectorAnchors, i, by.x, by.y), false);
      return;
    }
    return;
  }
  if (fullscreen && key === "Escape") return exitFullscreen();
  if (ctrl && lower === "z") {
    k.prevent();
    void (shift ? redo() : undo());
    return;
  }
  if (ctrl && lower === "y" && !shift) {
    k.prevent();
    void redo();
    return;
  }
  if (ctrl && key === "\\") {
    k.prevent();
    toggleInspector();
    return;
  }
  // One artboard on its own zooms over its fitted size; filling the window, it can't.
  if ((expanded || mode === "prototype") && ctrl && ["=", "+", "-", "0"].includes(key)) {
    k.prevent();
    if (fit === "fill") return flash(t.toZoomSwitchToFit);
    return setSingleZoom((z) => (key === "0" ? 1 : Math.min(8, Math.max(0.25, key === "-" ? z / 1.25 : z * 1.25))));
  }
  if (ctrl && (key === "=" || key === "+")) {
    k.prevent();
    return zoomStep(1);
  }
  if (ctrl && key === "-") {
    k.prevent();
    return zoomStep(-1);
  }
  if (ctrl && key === "0") {
    k.prevent();
    return fitAll();
  }
  if (shift && !ctrl && (key === "!" || k.code === "Digit1")) return fitAll();
  if (shift && !ctrl && (key === "@" || key === '"' || k.code === "Digit2")) return fitSelection();
  if (shift && !ctrl && lower === "g" && !alt) return toggleGuides();
  if (expanded || mode === "prototype") {
    if (key === "Escape") {
      if (expanded) setExpanded(null);
      else setMode("canvas");
      return;
    }
    if (expanded && (key === "ArrowRight" || key === "PageDown" || key === "ArrowLeft" || key === "PageUp")) {
      const list = boards;
      const i = list.findIndex((b) => b.id === expanded);
      const j = i + (key === "ArrowRight" || key === "PageDown" ? 1 : -1);
      if (list.length < 2) flash(t.onlyArtboard);
      else if (j < 0) flash(t.firstArtboard);
      else if (j >= list.length) flash(t.lastArtboard);
      else {
        setExpanded(list[j].id);
        // Read out: which artboard of how many, and whether it's locked.
        const said = t.artboardOfCount.replace("{index}", String(j + 1)).replace("{count}", String(list.length)).replace("{title}", list[j].title);
        setSpoken(list[j].locked ? `${said}. ${t.nameLocked.replace("{name}", list[j].title)}` : said);
      }
      return;
    }
    // The prototype's arrows and page keys go to the previous or next screen.
    if (!expanded && (key === "ArrowRight" || key === "PageDown" || key === "ArrowLeft" || key === "PageUp")) {
      k.prevent();
      const i = prototypeScreens.findIndex((x) => x.board.id === screenBoard?.board.id);
      const next = prototypeScreens[i + (key === "ArrowRight" || key === "PageDown" ? 1 : -1)];
      if (!next) return;
      if (next.page.id !== effectivePage) setPageId(next.page.id);
      setScreen(next.board.id);
      setSpoken(t.artboardOfCount.replace("{index}", String(prototypeScreens.indexOf(next) + 1)).replace("{count}", String(prototypeScreens.length)).replace("{title}", next.board.title));
      return;
    }
  }
  if (key === "Escape") {
    if (playing.length) return setPlaying([]);
    if (draft) return setDraft(null);
    if (scaling) return setScaling(false);
    if (tool !== "select") return setTool("select");
    if (sel.el) {
      const board = sel.el.board;
      return setSel({ items: [board], el: null });
    }
    return setSel(NOTHING);
  }
  if (ctrl && lower === "a") {
    k.prevent();
    const all = () => setSel({ items: items.filter((i) => !i.locked).map((i) => i.id), el: null });
    // Inside an artboard: the element's siblings first, then the whole canvas.
    if (sel.el) {
      void ask<number>(frameFor(sel.el.board), "selectSiblings").then((n) => {
        if (!n) all();
      });
      return;
    }
    all();
    return;
  }
  if (ctrl && alt && lower === "c") return void cmd.copyProps();
  if (ctrl && alt && lower === "v") return void cmd.pasteProps();
  if (ctrl && alt && lower === "l") {
    const chosen = sel.items.filter((id) => boards.some((b) => b.id === id));
    if (chosen.length > 1) return flash(t.copyLinkOneArtboard);
    return void cmd.copyLink(chosen.length === 1 ? { board: chosen[0] } : { page: effectivePage });
  }
  if (ctrl && shift && lower === "c") return void copyAsPng();
  if (ctrl && lower === "c") return void cmd.copy();
  if (ctrl && lower === "x") return void cmd.cut();
  // From the canvas the paste event that follows decides (something copied outside since may
  // win); a key from an artboard's page brings no paste event, so the design's copy is pasted.
  if (ctrl && lower === "v" && !shift && designClip() && !k.native) return void cmd.paste();
  // Ctrl+Shift+V takes what's on the system clipboard (a picture or text), even over the
  // design's own copy. The browser's own Ctrl+Shift+V would paste text only.
  if (ctrl && lower === "v" && shift) {
    k.prevent();
    return void latestRef.current.pasteSystem();
  }
  if (ctrl && lower === "d") {
    k.prevent();
    return void cmd.duplicate();
  }
  if (ctrl && lower === "g") {
    k.prevent();
    return void (shift ? cmd.ungroup() : cmd.group());
  }
  if (ctrl && lower === "l") {
    k.prevent();
    return void cmd.lock();
  }
  if (ctrl && (key === "]" || key === "}")) return void cmd.order(shift || alt ? "front" : "forward");
  if (ctrl && (key === "[" || key === "{")) return void cmd.order(shift || alt ? "back" : "backward");
  if (ctrl) return;
  if (key === "]" || key === "}") return void cmd.order("front");
  if (key === "[" || key === "{") return void cmd.order("back");
  if (key === "Delete" || key === "Backspace") return void cmd.del();
  if (alt && ["w", "a", "s", "d", "h", "v"].includes(lower) && (sel.items.length > 1 || sel.el)) {
    const map = { w: "top", a: "left", s: "bottom", d: "right", h: "hcenter", v: "vcenter" } as const;
    return void cmd.align(map[lower as keyof typeof map]);
  }
  if (key.startsWith("Arrow")) {
    const step = shift ? 10 : 1;
    const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
    const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
    return void cmd.nudge(dx, dy);
  }
  if (key === "Enter" && !shift) {
    const b = sel.items.length === 1 ? boards.find((x) => x.id === sel.items[0]) : null;
    if (b) return void ask(frameFor(b.id), "selectRel", { rel: "first" });
    if (sel.el) return void ask(frameFor(sel.el.board), "selectRel", { rel: "child" });
    if (oneObject?.kind === "note") return editNote(oneObject.id);
    if (oneObject?.kind === "shape" && oneObject.shape === "pen") return enterVector(oneObject.id);
    return;
  }
  if (key === "Enter" && shift && sel.el) {
    if (sel.el.info.path.length <= 1) return setSel({ items: [sel.el.board], el: null });
    return void ask(frameFor(sel.el.board), "selectRel", { rel: "parent" });
  }
  if (key === "Tab" && sel.el) {
    k.prevent();
    return void ask(frameFor(sel.el.board), "selectRel", { rel: shift ? "prev" : "next" });
  }
  // Artboards and notes: the next or previous piece of the page, in reading order.
  if (key === "Tab" && sel.items.length && !alt && !ctrl) {
    k.prevent();
    const list = readingOrder(items.filter((i) => !i.locked || sel.items.includes(i.id)), boxOf);
    const at = list.findIndex((i) => i.id === sel.items[sel.items.length - 1]);
    const next = list[(at + (shift ? -1 : 1) + list.length) % list.length];
    if (next) {
      setSel({ items: [next.id], el: null });
      if (next.kind === "artboard") setSpoken(t.artboardOfCount.replace("{index}", String(boards.indexOf(next as ArtboardItem) + 1)).replace("{count}", String(boards.length)).replace("{title}", (next as ArtboardItem).title));
    }
    return;
  }
  if (shift && lower === "h") return void cmd.flip("h");
  if (shift && lower === "v") return void cmd.flip("v");
  if (shift && lower === "x") return void cmd.swap();
  if (shift && lower === "a" && sel.el) return void cmd.elAction("wrapFlex");
  if (shift && lower === "l") return chooseShape("arrow");
  if (shift) return;
  if (lower === "x") return void cmd.noFill();
  if (lower === "k" && sel.el) return isDrawingPart(sel.el.info.tag) ? flash(t.drawingScalesWhole) : setScaling(true);
  if (lower === "c" && !alt) return setTool(tool === "comment" ? "select" : "comment");
  if (key === " " && !space && !k.repeat && !alt) {
    setSpace(true);
    return;
  }
  const mapped = TOOL_KEYS[lower];
  if (!mapped || alt) return;
  if (mapped === "rect" || mapped === "oval" || mapped === "line") return chooseShape(mapped);
  setTool(mapped as Tool);
}
