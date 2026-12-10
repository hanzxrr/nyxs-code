import type { PointerState } from "./player";

/**
 * The pointers a theme shader sees, as 'claude-code/shader' describes them: the hovering mouse is
 * one, each press comes as a new one after the others (down 1, age 0 on its first frame), and one
 * that lifted stays up to a second with `gone` counting up. Four at most, in arrival order.
 */

interface Entry {
  id: number | "hover";
  born: number;
  down: number;
  x: number;
  y: number;
  px: number | null;
  py: number | null;
  over: number;
  goneAt: number | null;
}

const KEEP_GONE_S = 1;

export interface PointerFeed {
  read(): PointerState[];
  dispose(): void;
}

/** Tracks the window's pointer; `isOver` says whether a point is over part of the app rather than bare backdrop. */
export function createPointerFeed(isOver: (target: Element | null) => boolean): PointerFeed {
  let entries: Entry[] = [];
  const now = () => performance.now() / 1000;
  const overAt = (e: PointerEvent) => (isOver(e.target instanceof Element ? e.target : null) ? 1 : 0);

  const hover = (): Entry | undefined => entries.find((x) => x.id === "hover" && x.goneAt === null);
  const add = (entry: Entry) => {
    entries.push(entry);
    while (entries.length > 4) {
      const gone = entries.findIndex((x) => x.goneAt !== null);
      entries.splice(gone >= 0 ? gone : 0, 1);
    }
  };

  const move = (e: PointerEvent) => {
    const t = now();
    if (e.pointerType === "mouse") {
      const h = hover();
      if (h) Object.assign(h, { x: e.clientX, y: e.clientY, over: overAt(e) });
      else add({ id: "hover", born: t, down: 0, x: e.clientX, y: e.clientY, px: null, py: null, over: overAt(e), goneAt: null });
    }
    const press = entries.find((x) => x.id === e.pointerId && x.goneAt === null);
    if (press) Object.assign(press, { x: e.clientX, y: e.clientY, over: overAt(e) });
  };
  const down = (e: PointerEvent) => {
    add({ id: e.pointerId, born: now(), down: 1, x: e.clientX, y: e.clientY, px: null, py: null, over: overAt(e), goneAt: null });
  };
  const up = (e: PointerEvent) => {
    const press = entries.find((x) => x.id === e.pointerId && x.goneAt === null);
    if (press) press.goneAt = now();
  };
  const leave = () => {
    const h = hover();
    if (h) h.goneAt = now();
  };
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("pointerdown", down, { passive: true });
  window.addEventListener("pointerup", up, { passive: true });
  window.addEventListener("pointercancel", up, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);

  return {
    read() {
      const t = now();
      entries = entries.filter((x) => x.goneAt === null || t - x.goneAt < KEEP_GONE_S);
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      return entries.map((x) => {
        const ux = x.x / w;
        const uy = 1 - x.y / h;
        const state: PointerState = {
          where: [ux, uy, x.px ?? ux, x.py ?? uy],
          info: [t - x.born, x.down, x.over, x.goneAt === null ? 0 : Math.max(1e-3, t - x.goneAt)],
        };
        x.px = ux;
        x.py = uy;
        return state;
      });
    },
    dispose() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.documentElement.removeEventListener("pointerleave", leave);
    },
  };
}

/** The prompt box's place, each edge 0 to 1 with y up; a middle-bottom guess when there is none. */
export function composerRect(): [number, number, number, number] {
  const el = document.querySelector("[data-composer]");
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  if (!el) return [0.3, 0.04, 0.7, 0.16];
  const r = el.getBoundingClientRect();
  return [r.left / w, 1 - r.bottom / h, r.right / w, 1 - r.top / h];
}

/** Whether a point is over the app (a control, a panel) rather than the bare backdrop. */
export function overApp(target: Element | null): boolean {
  if (!target) return false;
  return !!target.closest("button, a, input, textarea, select, [role=button], [role=menu], [contenteditable], [data-mod-panel], [data-composer], [data-mod-menu]");
}
