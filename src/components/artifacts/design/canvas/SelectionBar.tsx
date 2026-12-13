import { editDesign } from "@/lib/artifacts/design/designStore";
import { rememberRectRadius } from "@/lib/artifacts/design/rectRadius";
import type { Paint, CanvasItem, Page } from "@/lib/artifacts/design/model";
import { patchItems } from "@/lib/artifacts/design/ops";
import { assetUrl, isPicture, saveAsset } from "@/lib/artifacts/design/assets";
import { SelectionStrip } from "../SelectionStrip";
import type { DesignScope } from "./scope";

/** The selection's bar: with Select, or a pencil stroke chosen while drawing. */
export function SelectionBar({
  renderSingle, stripBox, tool, oneObject, busy, view, size, sel, codeDrawn, editingNote, scaling, setScaling, flash, cmd, artifactId, setPencil,
  page, setTool, startComment, mediaPiece, startPieceCrop, startCrop, crop, pieceCrop, t, setInspector, setInspectorTab,
}: Pick<DesignScope, "renderSingle" | "stripBox" | "tool" | "oneObject" | "busy" | "view" | "size" | "sel" | "codeDrawn" | "editingNote" | "scaling" | "setScaling" | "flash" | "cmd" | "artifactId" | "setPencil" | "page" | "setTool" | "startComment" | "mediaPiece" | "startPieceCrop" | "startCrop" | "crop" | "pieceCrop" | "t" | "setInspector" | "setInspectorTab"> & { page: Page }) {
  return (
    <>
      {!renderSingle && stripBox && (tool === "select" || (tool === "pencil" && oneObject?.kind === "shape" && oneObject.shape === "pen")) && !busy && (
        <SelectionStrip
          box={stripBox}
          view={view}
          area={size}
          item={sel.el ? null : oneObject}
          element={sel.el?.info ?? null}
          codeDrawn={!!sel.el && codeDrawn}
          count={sel.el ? 1 + (sel.el.more?.length ?? 0) : 1}
          editing={editingNote !== null}
          scaling={scaling}
          onScaleDone={(said) => {
            setScaling(false);
            if (said) flash(said);
          }}
          cmd={cmd}
          onPatch={(patch) => {
            if (!oneObject) return;
            rememberRectRadius(artifactId, oneObject, patch);
            if (oneObject.kind === "shape" && oneObject.shape === "pen" && patch.color) setPencil((p) => ({ ...p, color: patch.color as Paint }));
            editDesign((d) => patchItems(d, page.id, [oneObject.id], (i) => ({ ...i, ...patch }) as CanvasItem));
          }}
          onComment={() => {
            const b = stripBox;
            setTool("comment");
            void startComment(b.x, b.y, b.x + b.w, b.y + b.h, 0, 0);
          }}
          onCrop={() => (mediaPiece(oneObject?.id ?? null) && oneObject ? startPieceCrop(oneObject.id) : startCrop())}
          cropping={!!crop || (!!pieceCrop && pieceCrop === oneObject?.id)}
          coverUrl={oneObject?.kind === "shape" && oneObject.cover ? assetUrl(artifactId, oneObject.cover) : undefined}
          onCover={(f) => {
            const id = oneObject?.id;
            if (!id || !page || !isPicture(f)) return;
            void saveAsset(artifactId, f)
              .then((cover) => editDesign((d) => patchItems(d, page.id, [id], (i) => ({ ...i, cover }) as CanvasItem)))
              .catch(() => flash(t.pictureNotAdded));
          }}
          onProperties={() => {
            setInspector(true);
            setInspectorTab("properties");
          }}
          t={t}
        />
      )}
    </>
  );
}
