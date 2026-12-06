import { useEffect, type RefObject } from "react";
import { invoke } from "@/lib/ipc";
import { artifactById, saveArtifactThumb } from "@/lib/artifacts/artifactStore";
import type { PanelVisual } from "@/lib/visualPanel";

/** Lets the page draw (fonts, charts, animations) before its picture is taken. */
const SETTLE_MS = 1500;

/**
 * Takes the card's picture of an artifact when its current version has loaded in the panel and
 * the one kept is older than it, as Claude keeps a thumbnail of each artifact. It is taken from
 * the screen (`preview_capture_png`), the only way to see into the sandboxed frame.
 */
export function useArtifactThumbCapture(visual: PanelVisual, loaded: number, boxRef: RefObject<HTMLElement | null>, busy: boolean): void {
  useEffect(() => {
    const id = visual.artifactId;
    if (!id || !loaded || busy) return;
    const a = artifactById(id);
    if (!a || visual.artifactVersion !== a.version) return;
    if (a.thumb && (a.thumbAt ?? 0) >= a.updatedAt) return;
    const timer = setTimeout(() => {
      const box = boxRef.current;
      if (!box || document.hidden) return;
      const r = box.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) return;
      void invoke<string>("preview_capture_png", { x: r.left, y: r.top, width: r.width, height: r.height })
        .then((png) => saveArtifactThumb(id, png))
        .catch(() => {});
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [visual.artifactId, visual.artifactVersion, loaded, boxRef, busy]);
}
