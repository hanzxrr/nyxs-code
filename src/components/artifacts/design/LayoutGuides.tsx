import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { guideBands } from "@/lib/artifacts/design/guides";

/** An artboard's layout guides drawn over it (Shift+G hides them all). */
export function LayoutGuides({ board }: { board: ArtboardItem }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {(board.guides ?? [])
        .filter((g) => !g.hidden)
        .map((g, n) => {
          const color = g.color ?? "rgba(255,0,0,0.1)";
          if (g.kind === "grid") {
            const s = Math.max(2, g.size ?? 8);
            return <div key={n} className="absolute inset-0" style={{ backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`, backgroundSize: `${s}px ${s}px` }} />;
          }
          const cols = g.kind === "columns";
          return guideBands(g, cols ? board.w : board.h).map((b, i) => (
            <div key={`${n}-${i}`} className="absolute" style={cols ? { left: b.at, width: b.size, top: 0, bottom: 0, background: color } : { top: b.at, height: b.size, left: 0, right: 0, background: color }} />
          ));
        })}
    </div>
  );
}
