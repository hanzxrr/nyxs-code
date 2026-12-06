// F6 and Shift+F6 move the keyboard between the editor's regions: the top bars, the canvas, the
// floating bar over the selection, the tool bar and the properties panel. Each region is marked
// with `data-design-region="<order>"`; the ones not on screen are skipped.

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The regions inside `root`, in their order. */
export function regionsIn(root: HTMLElement): HTMLElement[] {
  const inside = [...root.querySelectorAll<HTMLElement>("[data-design-region]")];
  return (root.hasAttribute("data-design-region") ? [root, ...inside] : inside).sort((a, b) => Number(a.dataset.designRegion) - Number(b.dataset.designRegion));
}

/** The region `step` away from the one holding `active` (the first one when none does). */
export function nextRegion(regions: HTMLElement[], active: Element | null, step: 1 | -1): HTMLElement | null {
  if (!regions.length) return null;
  // The innermost region holding the focus (the canvas holds the bars drawn over it).
  const holding = regions.filter((r) => !!active && r.contains(active));
  const inner = holding.find((r) => !holding.some((o) => o !== r && r.contains(o)));
  const at = inner ? regions.indexOf(inner) : -1;
  if (at < 0) return step > 0 ? regions[0] : regions[regions.length - 1];
  return regions[(at + step + regions.length) % regions.length];
}

/** Gives a region the keyboard: its pressed control, else its first one, else the region itself. */
export function focusRegion(region: HTMLElement): void {
  if (region.tabIndex >= 0 || region.hasAttribute("data-design-region-self")) return region.focus({ preventScroll: true });
  const target = region.querySelector<HTMLElement>('[aria-pressed="true"]:not([disabled]), [aria-checked="true"]:not([disabled])') ?? region.querySelector<HTMLElement>(FOCUSABLE);
  (target ?? region).focus({ preventScroll: true });
}
