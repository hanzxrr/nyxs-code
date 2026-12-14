import { useMemo, useState } from "react";
import { useUnfoldedText } from "./load";
import type { DiffFile, Row } from "./parse";

// ── Rendering helpers ──────────────────────────────────────────────────────

export type Segment =
  | { kind: "rows"; rows: Row[]; key: string }
  | { kind: "gap"; key: string; newFrom: number; oldFrom: number; count: number | null };

/** Hunks with the unchanged stretches between them as foldable gaps (count known), plus a
 *  trailing "show more" (count unknown until the file is read). */
export function segmentsOf(file: DiffFile): Segment[] {
  const segs: Segment[] = [];
  let newEnd = 0;
  let oldEnd = 0;
  file.hunks.forEach((h, i) => {
    const newFirst = h.newCount === 0 ? h.newStart + 1 : h.newStart;
    const gap = newFirst - 1 - newEnd;
    if (gap > 0) segs.push({ kind: "gap", key: `g${i}`, newFrom: newEnd + 1, oldFrom: oldEnd + 1, count: gap });
    segs.push({ kind: "rows", rows: h.rows, key: `h${i}` });
    newEnd = h.newCount === 0 ? h.newStart : h.newStart + h.newCount - 1;
    oldEnd = h.oldCount === 0 ? h.oldStart : h.oldStart + h.oldCount - 1;
  });
  const whole = file.hunks.length === 1 && (file.hunks[0].oldCount === 0 || file.hunks[0].newCount === 0);
  if (file.hunks.length && !whole) segs.push({ kind: "gap", key: "tail", newFrom: newEnd + 1, oldFrom: oldEnd + 1, count: null });
  return segs;
}

/** Unfolds gaps on click, reading the file for the hidden lines. What the user unfolded is kept as
 *  stretches of the version before: a change somewhere else renumbers the gaps, and one inside
 *  cuts them in two. */
export function useExpansion(file: DiffFile, workspace: string) {
  const [open, setOpen] = useState<[from: number, to: number][]>([]);
  const lines = useUnfoldedText(workspace, file.path, open.length > 0);
  const segments = useMemo(() => segmentsOf(file), [file]);
  const reach = (seg: Segment & { kind: "gap" }) => (seg.count === null ? Infinity : seg.oldFrom + seg.count - 1);
  const expand = (key: string) => {
    const seg = segments.find((s) => s.key === key);
    if (seg?.kind === "gap") setOpen((o) => [...o, [seg.oldFrom, reach(seg)]]);
  };
  const view: Segment[] = [];
  for (const seg of segments) {
    if (seg.kind !== "gap") { view.push(seg); continue; }
    if (lines) {
      const count = seg.count ?? Math.max(0, lines.length - seg.newFrom + 1);
      if (count === 0) continue;
      if (open.some(([from, to]) => from <= reach(seg) && to >= seg.oldFrom)) {
        view.push({
          kind: "rows",
          key: seg.key,
          rows: lines.slice(seg.newFrom - 1, seg.newFrom - 1 + count).map((t, i) => ({ type: "context", text: t, newLn: seg.newFrom + i, oldLn: seg.oldFrom + i })),
        });
        continue;
      }
      view.push({ ...seg, count });
    } else view.push(seg);
  }
  return { view, expand };
}
