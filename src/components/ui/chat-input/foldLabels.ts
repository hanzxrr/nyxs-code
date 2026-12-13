import { useLayoutEffect, type RefObject } from "react";

// The row under the text box (machine, folder, worktree, permissions… and the model): where its
// buttons don't fit, some keep only their icon, one after another, instead of lying over each other.

/** The labels marked `data-fold`, the first to go first. The folder's is apart: it goes last, after
 *  the model's name has been cut. */
const ORDER = ["machine", "worktree", "permissions", "added"] as const;
const LAST = "folder";
/** The least of the model's name that's left before the folder's goes, and at all. */
const MODEL_NAME_MIN = 90;
const MODEL_NAME_LEAST = 40;

export interface RowSizes {
  /** What the row takes with everything shown. */
  full: number;
  /** What hiding each label saves, by its `data-fold`. */
  saves: Partial<Record<string, number>>;
  /** How wide the model's name is. */
  modelName: number;
}

/** Which labels to hide for a row of `width`, and whether even without them it needs a second line. */
export function foldsFor(width: number, { full, saves, modelName }: RowSizes): { hidden: string[]; wrap: boolean } {
  const hidden: string[] = [];
  let need = full;
  for (const fold of ORDER) {
    if (need <= width) return { hidden, wrap: false };
    if (!saves[fold]) continue;
    hidden.push(fold);
    need -= saves[fold];
  }
  const cutTo = (least: number) => need - Math.max(0, modelName - least);
  if (cutTo(MODEL_NAME_MIN) > width && saves[LAST]) {
    hidden.push(LAST);
    need -= saves[LAST];
  }
  return { hidden, wrap: cutTo(MODEL_NAME_LEAST) > width };
}

const gapOf = (el: Element) => Number.parseFloat(getComputedStyle(el).columnGap) || 0;

/** The row's sizes with every label shown: one layout. */
function measure(row: HTMLElement): RowSizes {
  const labels = [...row.querySelectorAll<HTMLElement>("[data-fold]")];
  for (const label of labels) label.removeAttribute("data-folded");
  const style = getComputedStyle(row);
  const name = row.querySelector<HTMLElement>("[data-model-name]");
  const cut = name ? name.scrollWidth - name.clientWidth : 0;
  let full = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight) + gapOf(row) + cut;
  // Each button by itself: a menu open over one isn't part of the row.
  for (const side of row.children) {
    for (const button of side.children) full += (button as HTMLElement).offsetWidth;
    full += Math.max(0, side.children.length - 1) * gapOf(side);
  }
  const saves: RowSizes["saves"] = {};
  for (const label of labels) {
    const fold = label.dataset.fold!;
    saves[fold] = (saves[fold] ?? 0) + label.offsetWidth + (label.parentElement ? gapOf(label.parentElement) : 0);
  }
  return { full, saves, modelName: name?.scrollWidth ?? 0 };
}

/** Keeps the labels of `ref`'s row that fit, as its width and what's in it change. The rest stay for
 *  screen readers, and show on hover. Written straight on the elements: dragging a panel's edge would
 *  otherwise draw the composer again at each step. */
export function useFoldingLabels(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    let sizes: RowSizes | null = null;
    const fit = () => {
      // No width: the window is minimized, or the composer hidden.
      if (!row.clientWidth) return;
      const { hidden, wrap } = foldsFor(row.clientWidth, (sizes ??= measure(row)));
      row.toggleAttribute("data-wrap", wrap);
      for (const label of row.querySelectorAll<HTMLElement>("[data-fold]")) {
        const fold = hidden.includes(label.dataset.fold!);
        label.toggleAttribute("data-folded", fold);
        tip(label, fold);
      }
      const name = row.querySelector<HTMLElement>("[data-model-name]");
      if (name) tip(name, name.scrollWidth > name.clientWidth);
    };
    const refit = () => {
      sizes = null;
      fit();
    };
    fit();
    const resized = new ResizeObserver(fit);
    resized.observe(row);
    // Another model, mode or folder, the worktree button appearing, the language.
    const changed = new MutationObserver(refit);
    changed.observe(row, { childList: true, characterData: true, subtree: true });
    let alive = true;
    void document.fonts?.ready.then(() => alive && refit());
    return () => {
      alive = false;
      resized.disconnect();
      changed.disconnect();
    };
  }, [ref]);
}

/** Says on hover what a hidden or cut label reads. */
function tip(label: HTMLElement, on: boolean): void {
  const button = label.closest<HTMLElement>("button, [data-fold-box]");
  if (!button) return;
  if (on) button.dataset.tooltip = label.textContent ?? "";
  else delete button.dataset.tooltip;
}
