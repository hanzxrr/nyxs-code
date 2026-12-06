import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { effectiveGuide, guideBands } from "@/lib/artifacts/design/guides";

/** An artboard's layout guides drawn over it (Shift+G hides them all): a grid's
 *  lines stay 1 screen pixel at any zoom and fade out when its cells get too small to read. */
export function LayoutGuides({ board, zoom = 1 }: { board: ArtboardItem; zoom?: number }) {
  const line = 1 / Math.max(zoom, 0.01);
  return (
    <div className="pointer-events-none absolute inset-0 z-[12] overflow-hidden" aria-hidden>
      {(board.guides ?? [])
        .filter((g) => !g.hidden)
        .map((g, n) => {
          const e = effectiveGuide(g);
          if (g.kind === "grid") {
            const s = e.size;
            return (
              <div
                key={n}
                data-guide="grid"
                className="absolute inset-0"
                style={{
                  backgroundImage: `linear-gradient(to right, ${e.color} ${line}px, transparent ${line}px), linear-gradient(to bottom, ${e.color} ${line}px, transparent ${line}px)`,
                  backgroundSize: `${s}px ${s}px`,
                  opacity: Math.min(1, Math.max(0, (s * zoom - 3) / 4)),
                }}
              />
            );
          }
          const cols = g.kind === "columns";
          return guideBands(g, cols ? board.w : board.h).map((b, i) => (
            <div key={`${n}-${i}`} className="absolute" style={cols ? { left: b.at, width: b.size, top: 0, bottom: 0, background: e.color } : { top: b.at, height: b.size, left: 0, right: 0, background: e.color }} />
          ));
        })}
    </div>
  );
}
