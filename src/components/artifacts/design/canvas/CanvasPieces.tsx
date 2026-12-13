import { turnPoint } from "@/lib/artifacts/design/geometry";
import { editDesign, replaceDesign } from "@/lib/artifacts/design/designStore";
import { radiusCss, MAIN_BOARD_ID, noteMetrics, SHAPE_FILL, STROKE, strokeOf, type CanvasItem, type Page, type DesignDoc } from "@/lib/artifacts/design/model";
import { pageOf, patchItems, removeItems } from "@/lib/artifacts/design/ops";
import { NO_CROP, panCrop } from "@/lib/artifacts/design/mediaCrop";
import { ArtboardFrame } from "../ArtboardFrame";
import { NoteView, ShapeView } from "../CanvasShapes";
import { cn } from "@/lib/utils";
import { LayoutGuides } from "../LayoutGuides";
import type { DesignScope } from "./scope";

/** The page's artboards and loose pieces, zoomed with the canvas, and what a tool is drawing. */
export function CanvasPieces({
  view, items, tool, artifactId, nonces, frameTool, capture, outDrag, boardPathItem, boardPath, guides, playing, measured, setMeasured, editingNote,
  noteStepRef, page, setEditingNote, rootRef, doc, flash, t, mediaPiece, pieceCrop, cropDragRef, setPieceCropTo, finishPieceCrop, ghost, shape, pencil,
}: Pick<DesignScope, "view" | "items" | "tool" | "artifactId" | "nonces" | "frameTool" | "capture" | "outDrag" | "boardPathItem" | "boardPath" | "guides" | "playing" | "measured" | "setMeasured" | "editingNote" | "noteStepRef" | "page" | "setEditingNote" | "rootRef" | "doc" | "flash" | "t" | "mediaPiece" | "pieceCrop" | "cropDragRef" | "setPieceCropTo" | "finishPieceCrop" | "ghost" | "shape" | "pencil"> & { page: Page; doc: DesignDoc }) {
  return (
    <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
      {items.map((i) => {
        if (i.kind === "artboard") {
          return (
            // A loose piece shows only its element: no shadow, no ground.
            <div
              key={i.id}
              className={cn("absolute", !i.frameless && "shadow-sm")}
              // A drawing tool over a locked artboard can't place anything there.
              style={{ left: i.x, top: i.y, width: i.w, height: i.h, borderRadius: radiusCss(i.radius), cursor: i.locked && tool !== "select" && tool !== "hand" && tool !== "comment" ? "not-allowed" : undefined }}
            >
              <ArtboardFrame artifactId={artifactId} item={i} nonce={nonces[i.source === "main" ? MAIN_BOARD_ID : i.id] ?? 0} tool={frameTool(i)} inert={capture || i.locked === true || (!!outDrag && outDrag.board !== i.id) || (!!boardPathItem && boardPath?.board === i.id)} />
              {guides && i.guides?.length && !playing.includes(i.id) ? <LayoutGuides board={i} zoom={view.zoom} /> : null}
            </div>
          );
        }
        const rot = i.rotate ? `rotate(${i.rotate}deg)` : undefined;
        if (i.kind === "note") {
          return (
            <div
              key={i.id}
              ref={(el) => {
                if (!el) return;
                const w = el.offsetWidth;
                const h = el.offsetHeight;
                const m = measured[i.id];
                if (!m || Math.abs(m.w - w) > 0.5 || Math.abs(m.h - h) > 0.5) queueMicrotask(() => setMeasured((cur) => ({ ...cur, [i.id]: { w, h } })));
              }}
              className="absolute"
              style={{ left: i.x, top: i.y, width: i.style === "title1" ? "max-content" : i.w, maxWidth: i.style === "title1" ? i.w : undefined, minHeight: i.style === "note" ? Math.min(noteMetrics(i.size, "note").minH, i.maxH ?? Infinity) : undefined, maxHeight: i.maxH, overflowY: i.maxH ? "auto" : undefined, transform: rot }}
            >
              <NoteView
                item={i}
                editing={editingNote === i.id}
                onText={(text) => {
                  // The first key of an edit opens its own undo step; the rest join it.
                  const merge = noteStepRef.current === i.id;
                  noteStepRef.current = i.id;
                  // The typed text carries its own list lines: a whole-note list set before goes.
                  editDesign((d) => patchItems(d, page.id, [i.id], (x) => ({ ...x, text, list: undefined }) as CanvasItem), { merge });
                }}
                onDone={() => {
                  setEditingNote(null);
                  // The canvas keeps the keyboard for its shortcuts.
                  rootRef.current?.focus({ preventScroll: true });
                  const cur = pageOf(doc, page.id)?.items.find((x) => x.id === i.id);
                  if (cur?.kind === "note" && !cur.text.trim() && cur.style === "title1") {
                    replaceDesign((d) => removeItems(d, page.id, [i.id]));
                    flash(t.emptyTextRemoved);
                  }
                }}
              />
            </div>
          );
        }
        return (
          <div key={i.id} className="absolute" style={{ left: i.x, top: i.y, width: i.shape === "line" || i.shape === "arrow" ? 0 : i.w, height: i.shape === "line" || i.shape === "arrow" ? 0 : i.h, transform: rot, transformOrigin: "center" }}>
            <ShapeView item={i} artifactId={artifactId} t={t} />
          </div>
        );
      })}
      {(() => {
        // While cropping: the picture follows the pointer; the wheel zooms it.
        const it = mediaPiece(pieceCrop);
        if (!it) return null;
        return (
          <div
            data-piece-crop
            className="absolute cursor-move outline outline-2 outline-[#2a78d6]"
            style={{ left: it.x, top: it.y, width: it.w, height: it.h, transform: it.rotate ? `rotate(${it.rotate}deg)` : undefined }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              cropDragRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              const d = cropDragRef.current;
              if (!d) return;
              cropDragRef.current = { x: e.clientX, y: e.clientY };
              // Along the picture's own sides: it may be turned or flipped.
              const by = turnPoint((e.clientX - d.x) / view.zoom, (e.clientY - d.y) / view.zoom, 0, 0, -(it.rotate ?? 0));
              setPieceCropTo(panCrop(it.crop ?? NO_CROP, it.flipX ? -by.x : by.x, it.flipY ? -by.y : by.y, it.w, it.h));
            }}
            onPointerUp={() => (cropDragRef.current = null)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              finishPieceCrop();
            }}
          />
        );
      })()}
      {ghost.box && tool === "artboard" && <div className="absolute border border-dashed border-[#2a78d6] bg-white/60" style={{ left: ghost.box.x, top: ghost.box.y, width: ghost.box.w, height: ghost.box.h }} />}
      {/* Over an artboard the piece is previewed in the accent, as an element of its page. */}
      {ghost.box && tool === "shape" && ghost.onBoard && (
        <div className="absolute" style={{ left: ghost.box.x, top: ghost.box.y, width: ghost.box.w, height: ghost.box.h, border: `${1.5 / view.zoom}px solid #2a78d6`, background: "color-mix(in srgb, #2a78d6 10%, transparent)", borderRadius: shape === "oval" ? "50%" : 0 }} />
      )}
      {ghost.note && tool === "note" && (
        <div className="pointer-events-none absolute rounded-[2px] border border-dashed border-black/25 opacity-70 shadow-md" style={{ left: ghost.note.x, top: ghost.note.y, width: 240, height: noteMetrics(14, "note").minH, background: "#fef3a2" }} />
      )}
      {ghost.box && tool === "shape" && !ghost.onBoard && (
        <div className="absolute opacity-70" style={{ left: ghost.box.x, top: ghost.box.y, width: ghost.box.w, height: ghost.box.h, background: SHAPE_FILL, borderRadius: shape === "oval" ? "50%" : 8 }} />
      )}
      {ghost.line && (
        <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
          <line x1={ghost.line.x0} y1={ghost.line.y0} x2={ghost.line.x1} y2={ghost.line.y1} stroke={STROKE} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
        </svg>
      )}
      {ghost.pen && (
        <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
          <path d={ghost.pen} fill="none" stroke={strokeOf(pencil.color)} strokeWidth={pencil.width} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
