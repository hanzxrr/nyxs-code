import type { DesignScope } from "./scope";

/** What a drag draws on the way: the marquee, snapping lines and measures. */
export function GestureMarks({ ghost, toScreen, view }: Pick<DesignScope, "ghost" | "toScreen" | "view">) {
  return (
    <>
      {ghost.marquee && (() => {
        const s = toScreen(ghost.marquee.x, ghost.marquee.y);
        return <div className="absolute bg-[#2a78d6]/10" style={{ left: s.x, top: s.y, width: ghost.marquee.w * view.zoom, height: ghost.marquee.h * view.zoom, outline: "1px solid #2a78d6", outlineOffset: -1 }} />;
      })()}
      {ghost.comment && (() => {
        const s = toScreen(ghost.comment.x, ghost.comment.y);
        const o = ghost.commentFrom ? toScreen(ghost.commentFrom.x, ghost.commentFrom.y) : null;
        return (
          <>
            <div className="absolute border border-dashed border-text-100" style={{ left: s.x, top: s.y, width: ghost.comment.w * view.zoom, height: ghost.comment.h * view.zoom }} />
            {o && <span className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-text-100 ring-[6px] ring-text-100/15" style={{ left: o.x, top: o.y }} />}
          </>
        );
      })()}
      {ghost.guides?.map((g, n) => {
        const a = g.axis === "x" ? toScreen(g.at, g.from) : toScreen(g.from, g.at);
        const len = (g.to - g.from) * view.zoom;
        if (g.gap != null)
          // An equal-spacing marker: a line across the gap, its size 5 px below it (or
          // beside it, for a vertical gap).
          return (
            <div key={n} className="absolute" style={g.axis === "y" ? { left: a.x, top: a.y, width: len, height: 1 } : { left: a.x, top: a.y, width: 1, height: len }}>
              <span className="absolute inset-0 bg-[#e5484d]" />
              <span
                className="absolute whitespace-nowrap rounded-[4px] bg-[#e5484d] px-[5px] py-px text-[11px] leading-[1.4] text-white tabular-nums"
                style={g.axis === "y" ? { left: "50%", top: 0, transform: "translate(-50%, 5px)" } : { top: "50%", left: 0, transform: "translate(5px, -50%)" }}
              >
                {Math.round(g.gap)}
              </span>
            </div>
          );
        return <div key={n} className="absolute bg-[#2a78d6]" style={g.axis === "x" ? { left: a.x, top: a.y, width: 1, height: len } : { left: a.x, top: a.y, width: len, height: 1 }} />;
      })}
      {ghost.label && ghost.label.x !== 0 && (() => {
        const s = toScreen(ghost.label.x, ghost.label.y);
        return (
          <div className="absolute -translate-x-1/2 whitespace-nowrap rounded-full bg-[#2a78d6] px-1.5 text-[11px] leading-[18px] text-white" style={{ left: s.x, top: s.y + 12 }}>
            {ghost.label.text}
          </div>
        );
      })()}
    </>
  );
}
