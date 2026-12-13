import { ask } from "@/lib/artifacts/design/boardBridge";
import { editDesign } from "@/lib/artifacts/design/designStore";
import type { ArtboardItem, CanvasItem } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { frameFor } from "@/lib/artifacts/design/frames";
import { exportBoards, type ExportKind } from "../exportDesign";
import type { DesignScope } from "./scope";

// Copy as PNG: a picture of the selected artboard or element, from the screen.
export async function copySelectionPng(env: Pick<DesignScope, "sel" | "boards" | "flash" | "t" | "artifactId">) {
  const { sel, boards, flash, t, artifactId } = env;
  const el = sel.el;
  const b = el ? boards.find((x) => x.id === el.board) : boards.find((x) => sel.items.includes(x.id));
  if (!b) return;
  // Said at once, as the picture takes a moment; the artboard on the canvas is drawn as it is.
  flash(t.copyingPng, true);
  const r = await exportBoards({ kind: "copyPng", boards: [b], artifactId, element: el ? el.info.rect : undefined, frame: frameFor(b.id), t });
  if (r) flash(r);
}

export async function exportChosen(format: "png" | "pdf", list: ArtboardItem[], scale: 1 | 2, env: Pick<DesignScope, "setExportPick" | "pickable" | "artifactId" | "doc" | "artifact" | "t" | "flash">) {
  const { setExportPick, pickable, artifactId, doc, artifact, t, flash } = env;
  setExportPick(null);
  const kind: ExportKind = format === "pdf" ? (list.length === pickable.length ? "allPdf" : "selectedPdf") : list.length === 1 ? (scale === 2 ? "png2" : "png1") : "allPng";
  const r = await exportBoards({ kind, boards: list, artifactId, doc: doc ?? undefined, name: artifact?.name ?? "Design", scale, t });
  if (r) flash(r);
}

export async function exportNow(kind: ExportKind, all: ArtboardItem[], env: Pick<DesignScope, "flash" | "t" | "page" | "setNotice" | "artifactId" | "doc" | "artifact">) {
  const { flash, t, page, setNotice, artifactId, doc, artifact } = env;
  // Loose pieces aren't pages of a document.
  const list = kind === "allPdf" || kind === "allPng" || kind === "selectedPdf" ? all.filter((b) => !b.frameless) : all;
  if (!list.length) return flash(t.nothingToExportPieces);
  // A fixed artboard whose page runs past its frame exports only the frame: say so, with the fix.
  const one = list[0];
  if ((kind === "png1" || kind === "png2") && one.print !== "flow" && one.expand !== "fill") {
    const size = await ask<{ w: number; h: number }>(frameFor(one.id), "size").catch(() => null);
    if (size && size.h > one.h + 1 && page) {
      const pg = page.id;
      setNotice({
        text: t.runsPastFrame.replace("{name}", one.title),
        action: t.fitToContent,
        run: () => editDesign((d) => patchItems(d, pg, [one.id], (i) => ({ ...i, h: Math.max(120, Math.min(8000, Math.ceil(size.h))) }) as CanvasItem)),
      });
    }
  }
  const r = await exportBoards({ kind, boards: list, artifactId, doc: doc ?? undefined, name: artifact?.name ?? "Design", t });
  if (r) flash(r);
}
