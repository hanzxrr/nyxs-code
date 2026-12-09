/**
 * Shapes a scene builds the same way every time it mounts (a pine's boughs, a head's skull), built once per key and
 * shared. In the editor each cut mounts the next shot's world anew, and building them again stopped the shot still
 * on screen for up to a second (agloe, 2026-12-09: a pine took 0.5 s). Whoever takes one must not change or dispose
 * it: the next world draws the same object. The oldest go past `MAX`.
 */
const kept = new Map<string, unknown>();
const MAX = 200;

export function builtOnce<T>(key: string, build: () => T): T {
  if (kept.has(key)) {
    const value = kept.get(key) as T;
    // Most recently used last: the oldest is the first to go.
    kept.delete(key);
    kept.set(key, value);
    return value;
  }
  const value = build();
  kept.set(key, value);
  if (kept.size > MAX) kept.delete(kept.keys().next().value!);
  return value;
}
