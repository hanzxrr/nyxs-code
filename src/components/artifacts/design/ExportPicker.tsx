import { useState } from "react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { cn } from "@/lib/utils";

/** The design's export from outside the canvas (the artifact's menu): the artboards to take,
 *  all of them at first, as PNGs (one, or several in a .zip, at 1× or 2×) or as one PDF. */
export function ExportPicker({
  format,
  boards,
  onExport,
  onClose,
  t,
}: {
  format: "png" | "pdf";
  boards: ArtboardItem[];
  onExport: (boards: ArtboardItem[], scale: 1 | 2) => void;
  onClose: () => void;
  t: Record<string, string>;
}) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(boards.map((b) => b.id)));
  const [scale, setScale] = useState<1 | 2>(2);
  const picked = boards.filter((b) => chosen.has(b.id));
  const title = format === "pdf" ? t.exportBoardsPdf : boards.length === 1 ? t.exportBoardPng : t.exportBoardsPng;
  const action = format === "pdf" ? t.exportNAsPdf.replace("{count}", String(picked.length)) : picked.length === 1 ? t.exportAtScale.replace("{scale}", String(scale)) : t.exportNPngs.replace("{count}", String(picked.length));
  return (
    <Dialog open onClose={onClose} className="max-h-[80vh] max-w-md" describedBy="dc-export-picker-hint">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <p id="dc-export-picker-hint" className="px-4 text-[13px] text-text-300">
        {t.chooseArtboards}
      </p>
      <div className="mx-4 mt-2 max-h-72 overflow-y-auto rounded-[8px] border border-bg-300 custom-scrollbar">
        {boards.map((b) => (
          <label key={b.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] text-text-100 hover:bg-bg-200">
            <input
              type="checkbox"
              aria-label={b.title}
              checked={chosen.has(b.id)}
              onChange={(e) =>
                setChosen((s) => {
                  const next = new Set(s);
                  if (e.target.checked) next.add(b.id);
                  else next.delete(b.id);
                  return next;
                })
              }
            />
            <span className="min-w-0 flex-1 truncate">{b.title}</span>
            <span className="shrink-0 tabular-nums text-[12px] text-text-400">
              {Math.round(b.w)} × {Math.round(b.h)}
            </span>
          </label>
        ))}
      </div>
      {format === "png" && (
        <div role="radiogroup" aria-label={t.exportScale} className="mx-4 mt-3 flex w-fit gap-0.5 rounded-[6px] bg-bg-200 p-0.5">
          {([1, 2] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={scale === s} onClick={() => setScale(s)} className={cn("h-6 rounded-[5px] px-3 text-[12px]", scale === s ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
              {s}×
            </button>
          ))}
        </div>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {t.cancel}
        </Button>
        <Button variant="primary" disabled={!picked.length} onClick={() => onExport(picked, scale)}>
          {action}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
