import { INSTANCE_TAG } from "@/lib/artifacts/design/components";
import { COMPONENT_COLOR } from "./settings";
import { SelectionRing } from "./SelectionRing";
import { VectorPoints } from "./VectorPoints";
import { CropBox } from "./CropBox";
import { fromPiece } from "@/lib/artifacts/design/pieceSpace";
import type { DesignScope } from "./scope";

/** What is hovered and selected: rings, handles, a path's points and the crop. */
export function SelectionMarks({
  hover, tool, busy, boards, sel, toScreen, view, hoverItem, items, live, selBoxes, crop, pressCrop, vectorItem, vectorAnchors, strokeHover, vector,
  pressPoint, pressHandle, t, selUnion, oneObject, selectedItems, startResize, startRotate, startLineEnd, elBox, boardPathItem, startElResize,
}: Pick<DesignScope, "hover" | "tool" | "busy" | "boards" | "sel" | "toScreen" | "view" | "hoverItem" | "items" | "live" | "selBoxes" | "crop" | "pressCrop" | "vectorItem" | "vectorAnchors" | "strokeHover" | "vector" | "pressPoint" | "pressHandle" | "t" | "selUnion" | "oneObject" | "selectedItems" | "startResize" | "startRotate" | "startLineEnd" | "elBox" | "boardPathItem" | "startElResize">) {
  return (
    <>
      {hover && (tool === "select" || tool === "comment") && !busy && (() => {
        const b = boards.find((x) => x.id === hover.board);
        if (!b || (sel.el && sel.el.board === hover.board && sel.el.info.rect.x === hover.rect.x && sel.el.info.rect.y === hover.rect.y)) return null;
        const s = toScreen(b.x + hover.rect.x, b.y + hover.rect.y);
        return <div className="absolute rounded-[1px]" style={{ left: s.x, top: s.y, width: hover.rect.w * view.zoom, height: hover.rect.h * view.zoom, outline: "1.5px solid #2a78d6" }} />;
      })()}
      {hoverItem && !sel.items.includes(hoverItem) && tool === "select" && (() => {
        const i = items.find((x) => x.id === hoverItem);
        if (!i) return null;
        const b = live(i);
        const s = toScreen(b.x, b.y);
        return <div className="absolute" style={{ left: s.x, top: s.y, width: b.w * view.zoom, height: b.h * view.zoom, outline: "1.5px solid #2a78d6", transform: i.rotate ? `rotate(${i.rotate}deg)` : undefined }} />;
      })()}

      {selBoxes.length > 1 &&
        selBoxes.map(({ item, box }) => {
          const s = toScreen(box.x, box.y);
          return <div key={item.id} className="absolute" style={{ left: s.x, top: s.y, width: box.w * view.zoom, height: box.h * view.zoom, outline: "1px solid #2a78d6" }} />;
        })}
      {crop && (() => {
        const b = boards.find((x) => x.id === crop.board);
        if (!b) return null;
        return <CropBox rect={{ x: b.x + crop.rect.x, y: b.y + crop.rect.y, w: crop.rect.w, h: crop.rect.h }} inset={crop.inset} view={view} onHandle={pressCrop} />;
      })()}
      {vectorItem && vectorAnchors && strokeHover && (
        <div
          className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
          style={{ left: strokeHover.x * view.zoom + view.x, top: strokeHover.y * view.zoom + view.y, outline: "1.5px solid #2a78d6" }}
          aria-hidden
        />
      )}
      {vectorItem && vectorAnchors && (
        <VectorPoints
          anchors={vectorAnchors}
          current={Math.min(vector?.point ?? 0, vectorAnchors.length - 1)}
          handle={vector?.handle}
          at={(q) => {
            const p = fromPiece(q, vectorItem);
            return toScreen(p.x, p.y);
          }}
          onPoint={pressPoint}
          onHandle={pressHandle}
          t={t}
        />
      )}
      {selUnion && busy !== "pan" && !vectorItem && (
        <SelectionRing
          box={selUnion}
          view={view}
          rotate={oneObject?.rotate}
          // A link card keeps its size: no handles, no rotation.
          corners={!selectedItems.every((i) => i.locked) && !(oneObject?.kind === "shape" && (oneObject.shape === "line" || oneObject.shape === "arrow" || oneObject.shape === "link"))}
          edges={selectedItems.every((i) => i.kind !== "artboard") && !(oneObject?.kind === "note") && !(oneObject?.kind === "shape" && oneObject.shape === "link")}
          noteSides={oneObject?.kind === "note"}
          rotatable={!!oneObject && oneObject.kind === "shape" && oneObject.shape !== "line" && oneObject.shape !== "arrow" && oneObject.shape !== "link" && !oneObject.locked}
          onResize={startResize}
          onRotate={startRotate}
          hideRing={!!(oneObject?.kind === "shape" && (oneObject.shape === "line" || oneObject.shape === "arrow"))}
          color={selectedItems.length && selectedItems.every((i) => i.kind === "artboard" && i.component) ? COMPONENT_COLOR : undefined}
        />
      )}
      {oneObject?.kind === "shape" && (oneObject.shape === "line" || oneObject.shape === "arrow") && !oneObject.locked && (
        <>
          {(["start", "end"] as const).map((end) => {
            const pt = end === "start" ? toScreen(oneObject.x, oneObject.y) : toScreen(oneObject.x + (oneObject.x2 ?? 0), oneObject.y + (oneObject.y2 ?? 0));
            return <div key={end} onPointerDown={(e) => startLineEnd(e, end)} className="pointer-events-auto absolute h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full bg-white" style={{ left: pt.x, top: pt.y, outline: "1.5px solid #2a78d6" }} />;
          })}
        </>
      )}
      {elBox && sel.el && !crop && !boardPathItem && (
        <SelectionRing box={elBox} view={view} corners={!sel.el.info.locked && !sel.el.more} edges={!sel.el.info.locked && !sel.el.more} onResize={startElResize} color={sel.el.info.tag === INSTANCE_TAG ? COMPONENT_COLOR : undefined} />
      )}
      {sel.el?.more && !crop && (() => {
        const b = boards.find((x) => x.id === sel.el?.board);
        if (!b) return null;
        return sel.el.more.map((m) => {
          const s = toScreen(b.x + m.rect.x, b.y + m.rect.y);
          return <div key={m.id} className="pointer-events-none absolute rounded-[1px]" style={{ left: s.x, top: s.y, width: m.rect.w * view.zoom, height: m.rect.h * view.zoom, outline: "1.5px solid #2a78d6" }} />;
        });
      })()}
    </>
  );
}
