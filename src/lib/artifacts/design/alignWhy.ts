import type { ElementInfo } from "./boardBridge";

export type AlignEdge = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** Why an element can't be aligned to `edge` from the inspector's bar, or undefined when it can.
 *  A positioned element aligns by its offsets; one in flow only across, by its auto margins. */
export function alignWhy(el: Pick<ElementInfo, "locked" | "computed" | "parentDisplay">, edge: AlignEdge, t: Record<string, string>, action: string): string | undefined {
  if (el.locked) return t.lockedUnlockFirst;
  const c = el.computed;
  const placed = /^(absolute|fixed)$/.test(c.position ?? "");
  if (placed) return c.translate && c.translate !== "none" ? t.alignTranslated : undefined;
  if (/(^|-)(flex|grid)$/.test(el.parentDisplay ?? "")) return t.alignPlacedByParent;
  if (edge === "top" || edge === "vcenter" || edge === "bottom") return t.alignPositionFirst.replace("{action}", action);
  if (/^inline($|-)/.test(c.display ?? "") && c.display !== "inline-block" && c.display !== "inline-flex" && c.display !== "inline-grid") return t.alignInline;
  return undefined;
}
