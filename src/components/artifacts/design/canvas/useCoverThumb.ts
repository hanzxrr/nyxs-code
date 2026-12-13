import { useEffect } from "react";
import { saveArtifactThumb } from "@/lib/artifacts/artifactStore";
import { invoke } from "@/lib/ipc";
import { boardFrames } from "@/lib/artifacts/design/frames";
import type { DesignScope } from "./scope";

/** The picture of the design on its artifact's card. */
export function useCoverThumb({ busy, sel, menu, tool, editingNote, editingText, doc, nonces, artifact, allBoards, effectivePage, vpRef, artifactId, view }: Pick<DesignScope, "busy" | "sel" | "menu" | "tool" | "editingNote" | "editingText" | "doc" | "nonces" | "artifact" | "allBoards" | "effectivePage" | "vpRef" | "artifactId" | "view">) {
  // The artifact's card shows its cover artboard (the one set as thumbnail, or the first), taken
  // from the screen a moment after the design settles, when nothing is selected over it.
  const thumbBusy = busy !== null || sel.items.length > 0 || !!sel.el || !!menu || tool !== "select" || !!editingNote || editingText;
  const thumbKey = `${JSON.stringify(doc?.pages[0]?.items.filter((i) => i.kind === "artboard").map((i) => [i.id, i.w, i.h]))}:${doc?.cover ?? ""}:${Object.values(nonces).join(",")}:${artifact?.version ?? 0}`;
  useEffect(() => {
    if (thumbBusy || !doc) return;
    const cover = (doc.cover && allBoards.find((x) => x.board.id === doc.cover)) || allBoards[0];
    if (!cover || cover.page.id !== effectivePage) return;
    const timer = window.setTimeout(() => {
      const f = boardFrames.get(cover.board.id);
      const area = vpRef.current?.getBoundingClientRect();
      const r = f?.getBoundingClientRect();
      if (!f || !area || !r || document.hidden) return;
      const x = Math.max(r.left, area.left);
      const y = Math.max(r.top, area.top + 52);
      const w = Math.min(r.right, area.right) - x;
      const h = Math.min(r.bottom, area.bottom - 60) - y;
      if (w < 80 || h < 60) return;
      void invoke<string>("preview_capture_png", { x, y, width: w, height: h })
        .then((png) => saveArtifactThumb(artifactId, png))
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
    // The key stands for what the picture shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumbKey, thumbBusy, effectivePage, view.zoom]);
}
