/** A list this long is drawn whole. Longer, only its stretches near the view are: ten thousand
 *  files at once froze the panel for seconds on every click. */
const WHOLE = 300;
/** About how many items a stretch has. */
const STRETCH = 32;

/** The items in stretches that keep their items when others come and go: an item starts one by
 *  its own name. Split every so many, a new file would move all the ones after it to another
 *  stretch, which would draw them again from scratch. */
export function stretches<T>(items: T[], keyOf: (item: T) => string): { key: string; items: T[] }[] {
  if (items.length <= WHOLE) return [{ key: "", items }];
  const out: { key: string; items: T[] }[] = [];
  for (const item of items) {
    const key = keyOf(item);
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
    // Mixed, so that names that only differ in their last number don't start one at a fixed pace.
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    if (!out.length || (hash >>> 12) % STRETCH === 0) out.push({ key: out.length ? key : "", items: [] });
    out[out.length - 1].items.push(item);
  }
  return out;
}
