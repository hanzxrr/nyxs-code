import type { Page } from "./model";

/** What a page holds, in words, for deleting it: "its artboard", "its 3
 *  artboards and one other object"… (null for an empty page). `many` says whether it's plural. */
export function pageContents(page: Page, t: Record<string, string>): { what: string; many: boolean } | null {
  const boards = page.items.filter((i) => i.kind === "artboard").length;
  const objects = page.items.length - boards;
  if (!boards && !objects) return null;
  const n = (s: string, count: number) => s.replace("{n}", String(count));
  if (!objects) return { what: boards === 1 ? t.pieceArtboardOne : n(t.pieceArtboards, boards), many: boards > 1 };
  if (!boards) return { what: objects === 1 ? t.pieceObjectOne : n(t.pieceObjects, objects), many: objects > 1 };
  const a = boards === 1 ? t.pieceArtboardOne : n(t.pieceArtboards, boards);
  const b = objects === 1 ? t.pieceOtherObjectOne : n(t.pieceOtherObjects, objects);
  return { what: t.pieceJoin.replace("{a}", a).replace("{b}", b), many: true };
}
