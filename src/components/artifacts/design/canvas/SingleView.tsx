import { useLayoutEffect, useRef, useState } from "react";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { ArtboardFrame } from "../ArtboardFrame";
import { cn } from "@/lib/utils";

/** One artboard on its own: at its size scaled down to fit (Fit), or filling the window (Fill). */
export function SingleView({ board, artifactId, nonce, fit, zoom = 1, live: playingNow }: { board: ArtboardItem; artifactId: string; nonce: number; fit: "fill" | "fit"; zoom?: number; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = 56;
  const scale = Math.min(1, (box.w - pad * 2) / board.w, (box.h - pad * 2) / board.h) * zoom;
  const over = zoom > 1;
  return (
    // Zoomed past the window, it scrolls instead of being cut.
    <div ref={ref} data-design-scroll={over ? "" : undefined} className={cn("absolute inset-0 flex", over ? "overflow-auto p-14" : "items-center justify-center overflow-hidden")}>
      {fit === "fill" ? (
        <div className="absolute inset-0 top-14">
          <ArtboardFrame artifactId={artifactId} item={board} nonce={nonce} tool={playingNow ? "play" : "select"} inert={false} frameKey={`${board.id}@single`} />
        </div>
      ) : (
        box.w > 0 && (
          <div className={cn("shrink-0 shadow-sm", over && "m-auto")} style={{ width: board.w * Math.max(0.05, scale), height: board.h * Math.max(0.05, scale) }}>
            <div className="origin-top-left" style={{ width: board.w, height: board.h, transform: `scale(${Math.max(0.05, scale)})` }}>
              <ArtboardFrame artifactId={artifactId} item={board} nonce={nonce} tool={playingNow ? "play" : "select"} inert={false} frameKey={`${board.id}@single`} />
            </div>
          </div>
        )
      )}
    </div>
  );
}
