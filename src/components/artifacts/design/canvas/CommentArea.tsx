import type { DesignScope } from "./scope";

/** The area being commented on, with a handle to resize it. */
export function CommentArea({ draft, toScreen, view, t, rootRef, setDraft }: Pick<DesignScope, "draft" | "toScreen" | "view" | "t" | "rootRef" | "setDraft">) {
  return (
    <>
      {draft?.area && (() => {
        // The area being commented on stays shown, with an 18 px handle to resize it.
        const a = draft.area;
        const s = toScreen(a.x, a.y);
        return (
          <div className="pointer-events-none absolute border border-dashed border-text-100" style={{ left: s.x, top: s.y, width: a.w * view.zoom, height: a.h * view.zoom }}>
            <span
              role="button"
              aria-label={t.resizeArea}
              className="pointer-events-auto absolute -bottom-[9px] -right-[9px] h-[18px] w-[18px] cursor-nwse-resize rounded-[4px] border-2 border-white bg-text-100 shadow"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                const r = rootRef.current?.getBoundingClientRect();
                const px = (e.clientX - (r?.left ?? 0) - view.x) / view.zoom;
                const py = (e.clientY - (r?.top ?? 0) - view.y) / view.zoom;
                const w = Math.max(8, px - a.x);
                const h = Math.max(8, py - a.y);
                setDraft((d) => (d && d.area ? { ...d, area: { ...d.area, w, h }, x: d.area.x + w } : d));
              }}
            />
          </div>
        );
      })()}
    </>
  );
}
