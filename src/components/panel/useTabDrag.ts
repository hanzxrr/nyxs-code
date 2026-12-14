import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";

/** How far the pointer goes before a press on a tab is a drag. */
const START_PX = 4;
/** Room kept between the dragged tab and the ends of the bar. */
const EDGE_PX = 4;
const SLIDE = "transform 200ms cubic-bezier(0.2, 0, 0, 1)";

interface Drag {
  id: string;
  el: HTMLElement;
  pointerId: number;
  startX: number;
  /** Where in the tab it was grabbed. */
  grabX: number;
  lastX: number;
  live: boolean;
  stop: () => void;
}

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function moveTo(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter((x) => x !== id);
  rest.splice(to, 0, id);
  return rest;
}

/** Dragging the bar's tabs to arrange them: the tab goes with the pointer, the others slide to make
 *  it room, and the order changes when it's let go. Escape, or the window losing the focus, takes
 *  it back. Each tab is a `[data-tab-id]` child of `listRef`, which has to be their offset parent. */
export function useTabDrag({ listRef, ids, onReorder, onActivate, onMoved }: {
  listRef: RefObject<HTMLDivElement | null>;
  ids: string[];
  onReorder: (ids: string[]) => void;
  onActivate: (id: string) => void;
  onMoved: (id: string, ids: string[]) => void;
}) {
  const [over, setOver] = useState<{ id: string; to: number } | null>(null);
  const order = over && ids.includes(over.id) ? moveTo(ids, over.id, over.to) : ids;
  const drag = useRef<Drag | null>(null);
  /** Where each tab was drawn before the change being made, to slide it from there. */
  const before = useRef<Map<string, number> | null>(null);
  const latest = useRef({ ids, over, onReorder, onActivate, onMoved });
  useLayoutEffect(() => { latest.current = { ids, over, onReorder, onActivate, onMoved }; });

  const tabEls = () => [...(listRef.current?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? [])];
  const restLeft = (list: HTMLElement, el: HTMLElement) => list.getBoundingClientRect().left - list.scrollLeft + el.offsetLeft;

  /** Draws the dragged tab under the pointer, never out of the bar. */
  const follow = () => {
    const d = drag.current;
    const list = listRef.current;
    if (!d?.live || !list) return;
    const box = list.getBoundingClientRect();
    const left = Math.min(Math.max(d.lastX - d.grabX, box.left + EDGE_PX), box.right - EDGE_PX - d.el.offsetWidth);
    d.el.style.transition = "none";
    d.el.style.transform = `translateX(${left - restLeft(list, d.el)}px)`;
  };
  const followRef = useRef(follow);
  useLayoutEffect(() => { followRef.current = follow; });

  const draw = (change: () => void) => {
    before.current = new Map(tabEls().map((el) => [el.dataset.tabId ?? "", el.getBoundingClientRect().left]));
    for (const el of tabEls()) {
      el.style.transition = "none";
      el.style.transform = "";
    }
    flushSync(change);
  };
  useLayoutEffect(() => {
    const was = before.current;
    const list = listRef.current;
    before.current = null;
    if (!was || !list) return;
    const dragged = drag.current?.live ? drag.current.el : null;
    const sliding: HTMLElement[] = [];
    for (const el of list.querySelectorAll<HTMLElement>("[data-tab-id]")) {
      const from = was.get(el.dataset.tabId ?? "");
      if (el === dragged || from === undefined || still()) continue;
      const by = from - restLeft(list, el);
      if (Math.abs(by) < 1) continue;
      el.style.transform = `translateX(${by}px)`;
      sliding.push(el);
    }
    followRef.current();
    if (!sliding.length) return;
    // Laid out where they were first, so the change of place below is a transition.
    void list.offsetWidth;
    for (const el of sliding) {
      el.style.transition = SLIDE;
      el.style.transform = "";
    }
  });

  const finish = (keep: boolean) => {
    const d = drag.current;
    if (!d) return;
    d.stop();
    const { ids: now, over: at } = latest.current;
    const moved = keep && d.live && !!at && now.indexOf(at.id) !== at.to;
    const live = d.live;
    d.live = false;
    if (live) {
      draw(() => {
        setOver(null);
        if (moved && at) latest.current.onReorder(moveTo(now, at.id, at.to));
      });
    }
    drag.current = null;
    if (moved && at) latest.current.onMoved(at.id, moveTo(now, at.id, at.to));
  };

  const move = (x: number) => {
    const d = drag.current;
    const list = listRef.current;
    if (!d || !list) return;
    d.lastX = x;
    if (!d.live) {
      if (Math.abs(x - d.startX) < START_PX) return;
      d.live = true;
      // Over a page or a frame the moves would go to it.
      try { d.el.setPointerCapture(d.pointerId); } catch { /* the pointer is gone */ }
      flushSync(() => {
        latest.current.onActivate(d.id);
        setOver({ id: d.id, to: latest.current.ids.indexOf(d.id) });
      });
    }
    followRef.current();
    // It takes a tab's place once its own edge is a little past that one's middle.
    const left = x - d.grabX;
    const right = left + d.el.offsetWidth;
    let to = 0;
    for (const el of tabEls()) {
      if (el === d.el) continue;
      const middle = restLeft(list, el) + el.offsetWidth / 2;
      const slack = el.offsetWidth / 8;
      if (el.offsetLeft > d.el.offsetLeft ? right > middle + slack : left > middle - slack) to++;
    }
    if (latest.current.over?.to !== to) draw(() => setOver({ id: d.id, to }));
  };
  const handlers = useRef({ move, finish });
  useLayoutEffect(() => { handlers.current = { move, finish }; });
  // The panel hid, or its view failed, half way through.
  useEffect(() => () => drag.current?.stop(), []);

  const startDrag = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || drag.current || (e.target as HTMLElement).closest("button")) return;
    const el = e.currentTarget;
    const { pointerId, clientX } = e;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      // Let go outside the window, where it couldn't be seen.
      if (ev.buttons & 1) handlers.current.move(ev.clientX);
      else handlers.current.finish(true);
    };
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === pointerId) handlers.current.finish(true); };
    const cancel = () => handlers.current.finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !drag.current?.live) return;
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    };
    const noMenu = (ev: Event) => {
      if (!drag.current?.live) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("contextmenu", noMenu, true);
    window.addEventListener("blur", cancel);
    drag.current = {
      id, el, pointerId, startX: clientX, lastX: clientX, live: false,
      grabX: clientX - el.getBoundingClientRect().left,
      stop: () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", cancel);
        document.removeEventListener("keydown", onKey, true);
        document.removeEventListener("contextmenu", noMenu, true);
        window.removeEventListener("blur", cancel);
      },
    };
  };

  /** Moves a tab one place with the keyboard. */
  const nudge = (id: string, by: 1 | -1) => {
    const to = ids.indexOf(id) + by;
    if (to < 0 || to >= ids.length) return;
    const next = moveTo(ids, id, to);
    draw(() => onReorder(next));
    tabEls().find((el) => el.dataset.tabId === id)?.focus();
    onMoved(id, next);
  };

  return { order, dragging: over?.id ?? null, startDrag, nudge };
}
