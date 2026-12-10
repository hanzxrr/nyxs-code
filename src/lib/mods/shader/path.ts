/** The module's path inside the mod's folder, relative to its hooks module's folder; null if it leaves it. */
export function shaderPath(root: string, entry: string | undefined, module: string): string | null {
  const base = (entry ?? "").split("/").slice(0, -1);
  const parts = [...base];
  for (const seg of module.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  if (!parts.length || !/\.(ts|tsx|js|mjs)$/.test(parts[parts.length - 1])) return null;
  return `${root.replace(/[\\/]+$/, "")}/${parts.join("/")}`;
}
