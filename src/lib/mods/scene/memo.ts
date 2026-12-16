/**
 * What a scene costs once and never changes for the same Svg, kept between plays. Finding where
 * each piece is (drawing it and reading its pixels, three times) was 90 % of starting a scene, up to
 * a second on the page's thread (Paper Garden, 2026-12-15), and the scene started again each time
 * the theme came back: opening an artifact, coming back from another page, a hook that answered late.
 */

/** Bumped when the way boxes are found changes, so boxes found the old way aren't used. */
const VERSION = 1;
const PREFIX = `nyxs.sceneBoxes.v${VERSION}:`;
/** Scenes whose boxes stay stored: a few themes tried in a row, without growing for good. */
const MAX_STORED = 8;
/** Scenes kept compiled in memory: the one shown and the one before (a preview, the fireworks). */
const MAX_IN_MEMORY = 3;

export type Boxes = (number[] | null)[];

/** FNV-1a of the Svg with its length: a key for it that fits in storage's names. */
export function sceneKey(source: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    h ^= source.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}-${source.length.toString(36)}`;
}

/** A small map that forgets the entry used longest ago. */
export class Recent<V> {
  private readonly items = new Map<string, V>();
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }

  get(key: string): V | undefined {
    const v = this.items.get(key);
    if (v === undefined) return undefined;
    this.items.delete(key);
    this.items.set(key, v);
    return v;
  }

  set(key: string, value: V): void {
    this.items.delete(key);
    this.items.set(key, value);
    while (this.items.size > this.max) this.items.delete(this.items.keys().next().value as string);
  }
}

const inMemory = new Recent<Boxes>(MAX_IN_MEMORY);

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function validBoxes(v: unknown): v is Boxes {
  return Array.isArray(v) && v.every((b) => b === null || (Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number" && Number.isFinite(n))));
}

/** The boxes found earlier for this Svg with `pieces` pieces, from memory or from storage. */
export function knownBoxes(source: string, pieces: number, store: Storage | null = storage()): Boxes | null {
  const key = sceneKey(source);
  const held = inMemory.get(key);
  if (held && held.length === pieces) return held;
  try {
    const raw = store?.getItem(PREFIX + key);
    if (!raw) return null;
    const boxes: unknown = JSON.parse(raw);
    if (!validBoxes(boxes) || boxes.length !== pieces) return null;
    inMemory.set(key, boxes);
    return boxes;
  } catch {
    return null;
  }
}

/** Keeps the boxes found for this Svg, dropping the stored scenes used longest ago past `MAX_STORED`. */
export function rememberBoxes(source: string, boxes: Boxes, store: Storage | null = storage()): void {
  const key = sceneKey(source);
  inMemory.set(key, boxes);
  if (!store) return;
  try {
    store.setItem(PREFIX + key, JSON.stringify(boxes));
    const order = JSON.parse(store.getItem(`${PREFIX}order`) ?? "[]") as unknown;
    const keys = (Array.isArray(order) ? order.filter((k): k is string => typeof k === "string" && k !== key) : []).concat(key);
    for (const old of keys.splice(0, Math.max(0, keys.length - MAX_STORED))) store.removeItem(PREFIX + old);
    store.setItem(`${PREFIX}order`, JSON.stringify(keys));
  } catch {
    // Full or unavailable storage: the boxes are found again next time.
  }
}
