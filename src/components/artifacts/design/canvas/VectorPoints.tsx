import { isSmooth, type Anchor } from "@/lib/artifacts/design/vector";
import { cn } from "@/lib/utils";

/** A stroke's points in vector mode: every anchor, and the current one's handles. */
export function VectorPoints({
  anchors,
  current,
  at,
  onPoint,
  onHandle,
  handle,
  t,
}: {
  anchors: Anchor[];
  current: number;
  /** The current point's handle Tab is on. */
  handle?: "in" | "out";
  at: (q: { x: number; y: number }) => { x: number; y: number };
  onPoint: (e: React.PointerEvent, n: number) => void;
  onHandle: (e: React.PointerEvent, which: "in" | "out") => void;
  t: Record<string, string>;
}) {
  const a = anchors[current];
  return (
    <>
      <svg className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {(["in", "out"] as const).map((w) => {
          const hnd = a[w];
          if (!hnd) return null;
          const p1 = at(a);
          const p2 = at(hnd);
          return <line key={w} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#2a78d6" strokeWidth={1} />;
        })}
      </svg>
      {(["in", "out"] as const).map((w) => {
        const hnd = a[w];
        if (!hnd) return null;
        const p2 = at(hnd);
        return (
          <div
            key={w}
            role="button"
            aria-label={(w === "in" ? t.handleBefore : t.handleAfter).replace("{index}", String(current + 1))}
            aria-pressed={handle === w}
            onPointerDown={(e) => onHandle(e, w)}
            className="pointer-events-auto absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full bg-[#2a78d6]"
            style={{ left: p2.x, top: p2.y, outline: handle === w ? "1.5px solid #2a78d6" : undefined, outlineOffset: 1.5 }}
          />
        );
      })}
      {anchors.map((q, n) => {
        const s2 = at(q);
        return (
          <div
            key={n}
            role="button"
            aria-label={t.pointOf.replace("{index}", String(n + 1)).replace("{count}", String(anchors.length)).replace("{kind}", isSmooth(q) ? t.smooth : t.corner)}
            aria-pressed={n === current && !handle}
            onPointerDown={(e) => onPoint(e, n)}
            className={cn("pointer-events-auto absolute h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full", n === current ? "bg-[#2a78d6]" : "bg-white")}
            style={{ left: s2.x, top: s2.y, outline: "1.5px solid #2a78d6" }}
          />
        );
      })}
    </>
  );
}
