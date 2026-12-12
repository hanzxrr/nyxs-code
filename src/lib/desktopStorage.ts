import { loadGlobalConfig, updateProjectConfig } from "@/lib/globalConfig";

/** What `storage_usage` measures in Nyxs' folder (storage_usage.rs). */
export interface StorageUsage {
  path: string;
  total: number;
  parts: { name: string; bytes: number }[];
}

/** How many folders the storage bar names before putting the rest together. */
const SHOWN = 4;

/** The storage bar's parts: the largest folders, then the rest together. */
export function storageSlices(u: StorageUsage, rest: string, loose: string): { name: string; bytes: number }[] {
  const named = u.parts.map((p) => ({ name: p.name || loose, bytes: p.bytes })).filter((p) => p.bytes > 0);
  if (named.length <= SHOWN + 1) return named;
  const others = named.slice(SHOWN).reduce((n, p) => n + p.bytes, 0);
  return [...named.slice(0, SHOWN), { name: rest, bytes: others }];
}

/** The folders whose project settings the user trusted (`projects[path].trusted`), by path. */
export async function readTrustedFolders(): Promise<string[]> {
  const cfg = await loadGlobalConfig();
  return Object.entries(cfg.projects ?? {})
    .filter(([, p]) => p?.trusted === true)
    .map(([path]) => path)
    .sort((a, b) => a.localeCompare(b));
}

/** Takes the trust back: the next time the folder opens, Nyxs asks again before loading its
 *  project settings. */
export async function untrustFolder(path: string): Promise<void> {
  await updateProjectConfig(path, { trusted: false, trustedSettingsHash: undefined, trustedConfigs: undefined });
}
