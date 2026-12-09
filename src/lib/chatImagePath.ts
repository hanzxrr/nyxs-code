/** The absolute path an image written in a reply points at: a file:// URL, an absolute path, or
 *  one relative to the session's folder. */
export function imagePath(src: string, workspace: string | null): string | null {
  let p = src.trim().replace(/^file:\/\/\/?/i, "");
  try {
    p = decodeURIComponent(p);
  } catch {
    // Not percent-encoded as expected: use it as written.
  }
  if (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return null;
  if (/^[A-Za-z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\")) return p;
  if (!workspace) return null;
  const sep = workspace.includes("\\") ? "\\" : "/";
  return `${workspace.replace(/[\\/]+$/, "")}${sep}${p.replace(/^\.[\\/]/, "").replace(/[\\/]/g, sep)}`;
}
