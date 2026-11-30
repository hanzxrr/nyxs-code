/** The engine's code, bundled for the hidden page. Loaded on first use: it is close to 1 MB and
 *  only YouTube Music needs it. */
export async function loadEngineSource(): Promise<string> {
  return (await import("./page.ts?page-script")).default;
}

/** A short fingerprint of the engine's code (FNV-1a), so the app tells the engine left in the
 *  page by an earlier build from its own. */
export function fingerprint(code: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${code.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}
