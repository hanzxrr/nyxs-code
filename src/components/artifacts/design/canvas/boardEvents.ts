import { ask, onPageEvent } from "@/lib/artifacts/design/boardBridge";
import { editDesign, replaceDesign, saveBoardPage } from "@/lib/artifacts/design/designStore";
import { MAIN_BOARD_ID, type ArtboardItem } from "@/lib/artifacts/design/model";
import { groupOf, patchItems } from "@/lib/artifacts/design/ops";
import { boardFrames, boardOfWindow, refreshInstances } from "@/lib/artifacts/design/frames";
import { NOTHING } from "../commands";
import type { DesignScope } from "./scope";

export function listenToBoards(env: Pick<DesignScope, "latestRef" | "saveTimers" | "dragOutRef" | "setOutDrag" | "setSelState" | "setMenu" | "setHover" | "setHoverItem" | "setEditingText" | "rootRef" | "elementDragRef" | "gestureRef" | "setBusy" | "setSpace" | "setPageErrors">) {
  const {
    latestRef, saveTimers, dragOutRef, setOutDrag, setSelState, setMenu, setHover, setHoverItem, setEditingText, rootRef, elementDragRef, gestureRef,
    setBusy, setSpace, setPageErrors,
  } = env;
  const boardItem = (id: string) => latestRef.current.items.find((i): i is ArtboardItem => i.kind === "artboard" && i.id === id);
  const frameOrigin = (frameKey: string) => {
    const f = boardFrames.get(frameKey);
    const r = f?.getBoundingClientRect();
    return { left: r?.left ?? 0, top: r?.top ?? 0, scale: f && r && f.offsetWidth ? r.width / f.offsetWidth : 1 };
  };
  return onPageEvent((win, e) => {
    const frameKey = boardOfWindow(win);
    if (!frameKey) return;
    const id = frameKey.replace(/@.*$/, "");
    // `key` names the gesture (the engine's), so only edits of one gesture share an undo step.
    const save = (key = "") => {
      const prev = saveTimers.current.get(id);
      if (prev) clearTimeout(prev.timer);
      const job = () =>
        ask<string>(boardFrames.get(frameKey), "serialize").then(async (html) => {
          if (!html) return;
          const b = boardItem(id);
          await saveBoardPage(b?.source === "main" ? MAIN_BOARD_ID : id, html, key);
          // Its instances on the other artboards show the change.
          if (b?.component) void refreshInstances();
        });
      saveTimers.current.set(id, {
        job,
        timer: setTimeout(() => {
          saveTimers.current.delete(id);
          void job();
        }, 250),
      });
    };
    // Touching the design inside an artboard stops following Nyxs too (its wheel and clicks
    // come from its engine, not as the canvas's events).
    if (e.type === "wheel" || e.type === "drop" || (e.type === "selected" && (e.info || e.board))) latestRef.current.touched();
    // The dragged element is back over its artboard (its engine moves it again).
    if (e.type === "selected" && dragOutRef.current) setOutDrag(null);
    switch (e.type) {
      case "selected":
        // Picking something else in the artboard ends a drawing's point editing.
        latestRef.current.endBoardVector(e.info?.id ?? null);
        if (e.board) {
          const pick = groupOf(latestRef.current.items, id);
          const cur = latestRef.current.sel.items;
          setSelState({ items: e.shift ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : pick, el: null });
        } else if (e.info) setSelState({ items: [], el: { board: id, info: e.info, ...(e.extra?.length ? { more: e.extra } : {}) } });
        else if (latestRef.current.sel.el?.board === id) setSelState(NOTHING);
        // A new pick in an artboard closes the menu; the echo of a selection cleared from here
        // (choosing an artboard by its title opens its menu) doesn't.
        if (e.info || e.board) setMenu(null);
        break;
      case "hover":
        setHover(e.rect ? { board: id, rect: e.rect } : null);
        setHoverItem(null);
        break;
      case "contextmenu": {
        const o = frameOrigin(frameKey);
        setMenu({ target: e.id ? { kind: "element", board: id, href: e.href ?? "", at: { x: e.x, y: e.y } } : { kind: "board", id }, x: o.left + e.x * o.scale, y: o.top + e.y * o.scale });
        break;
      }
      case "changed":
        save(e.key ?? "");
        break;
      case "editing":
        setEditingText(e.on);
        // A frame from another origin can't take the keyboard by itself: give it, then the text.
        if (e.on) {
          boardFrames.get(frameKey)?.focus();
          void ask(boardFrames.get(frameKey), "refocus");
        }
        break;
      case "focus":
        // The canvas takes the keyboard, unless an artboard has it (a text being typed in).
        if (document.activeElement?.tagName !== "IFRAME") rootRef.current?.focus({ preventScroll: true });
        break;
      case "size": {
        // A flowing artboard grows with its page.
        const b = boardItem(id);
        const pg = latestRef.current.page;
        if (b && pg && b.print === "flow" && e.h > b.h + 1 && !frameKey.includes("@")) replaceDesign((d) => patchItems(d, pg.id, [id], (i) => ({ ...i, h: Math.min(8000, Math.ceil(e.h)) })));
        break;
      }
      case "elementDrag":
        elementDragRef.current = e.on ? frameKey : null;
        dragOutRef.current = e.on ? { frameKey, board: id, w: e.w ?? 0, h: e.h ?? 0, ox: e.ox ?? 0, oy: e.oy ?? 0, copy: !!e.copy, ghost: typeof e.ghost === "string" ? e.ghost : undefined } : null;
        if (!e.on) setOutDrag(null);
        break;
      // An element dragged past its artboard's edge: a ghost at the pointer, then a drop on
      // another artboard or on the canvas.
      case "elementOut": {
        if (e.back) {
          setOutDrag(null);
          break;
        }
        const o = frameOrigin(frameKey);
        setOutDrag({ board: id, x: o.left + (e.x - e.ox) * o.scale, y: o.top + (e.y - e.oy) * o.scale, w: e.w * o.scale, h: e.h * o.scale, nw: e.w, nh: e.h, ghost: dragOutRef.current?.ghost, px: o.left + e.x * o.scale, py: o.top + e.y * o.scale, copy: e.copy });
        break;
      }
      case "elementDrop": {
        setOutDrag(null);
        const o = frameOrigin(frameKey);
        latestRef.current.dropElement({ board: id, sx: o.left + e.x * o.scale, sy: o.top + e.y * o.scale, ox: e.ox, oy: e.oy, w: e.w, h: e.h, copy: e.copy, html: e.html, styled: e.styled, label: e.label, elId: e.id });
        break;
      }
      case "boardDrag": {
        const b = boardItem(id);
        const pg = latestRef.current.page;
        if (!b || !pg || b.locked) break;
        if (e.phase === "move") {
          const first = gestureRef.current?.kind !== "move";
          if (first) {
            gestureRef.current = { kind: "move", ids: [id], sx: 0, sy: 0, started: true, alt: false, orig: new Map() };
            setBusy("move");
          }
          editDesign((d) => patchItems(d, pg.id, [id], (i) => ({ ...i, x: Math.round(i.x + (e.dx ?? 0)), y: Math.round(i.y + (e.dy ?? 0)) })), { merge: !first });
        } else {
          gestureRef.current = null;
          setBusy(null);
        }
        break;
      }
      case "dblclick":
        // Wait for the picture's selection to arrive, then crop it.
        if (e.vector) latestRef.current.enterBoardVector(id, e.vector);
        else if (e.image) setTimeout(() => latestRef.current.startCrop(), 80);
        else if (e.component) latestRef.current.openComponent(e.component);
        break;
      case "wheel": {
        const o = frameOrigin(frameKey);
        const mult = e.mode === 1 ? 16 : e.mode === 2 ? 400 : 1;
        latestRef.current.wheel(e.dx * mult * o.scale, e.dy * mult * o.scale, e.ctrl, o.left + e.x * o.scale, o.top + e.y * o.scale);
        break;
      }
      case "key":
        latestRef.current.onKey({ key: e.key, ctrl: e.ctrl, shift: e.shift, alt: e.alt, code: e.code ?? "", repeat: false, prevent: () => {} });
        break;
      case "keyup":
        if (e.key === " ") setSpace(false);
        break;
      case "drop":
        void latestRef.current.placeFiles(e.files, { board: id });
        break;
      case "navigate":
        latestRef.current.navigate(e.href);
        break;
      case "errors":
        setPageErrors((m) => ((m[id] ?? []).join("\n") === e.list.join("\n") ? m : { ...m, [id]: e.list }));
        break;
    }
  });
}
