import type { FsChange } from "@/lib/fsWatch";

/** A path as `fs-change` and the tree can both write it: `/` separators, no trailing slash, a
 *  Windows drive path case-insensitive. */
export function pathKey(p: string): string {
  const key = p.replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  return /^[a-z]:/i.test(key) ? key.toLowerCase() : key;
}

/** A refresh of the tree: the folders whose listing may have changed, or `null` for all. */
export interface TreeRefresh { n: number; dirs: ReadonlySet<string> | null; }

/** The folders a change can have added to or taken from: each changed path's own and its
 *  parent's. `null` when the paths aren't known or one is outside the folder (macOS can report
 *  `/private/var/…` for `/var/…`). */
export function changedDirs(workspace: string, change: FsChange): Set<string> | null {
  if (!change.paths) return null;
  const root = pathKey(workspace);
  const dirs = new Set<string>();
  for (const p of change.paths) {
    const key = pathKey(p);
    if (key !== root && !key.startsWith(`${root}/`)) return null;
    dirs.add(key);
    dirs.add(key.slice(0, Math.max(key.lastIndexOf("/"), root.length)));
  }
  return dirs;
}
