// A number field being dragged (its prefix or its row's label): its changes make one undo step.
let scrubbing: { changed: boolean } | null = null;

export function startScrub(): void {
  scrubbing = { changed: false };
}

export function endScrub(): void {
  scrubbing = null;
}

/** Whether a change joins the one before it, as part of the same drag of a number field. */
export function scrubMerges(): boolean {
  if (!scrubbing) return false;
  const merge = scrubbing.changed;
  scrubbing.changed = true;
  return merge;
}
