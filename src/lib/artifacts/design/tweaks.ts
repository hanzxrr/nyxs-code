// Tweaks, as Claude's: the controls a design declares for an artboard. Nyxs reads them from the
// page's CSS variables; these name them and group them by their first word.

/** "--accent-color" → "Accent color". */
export function tweakLabel(name: string): string {
  return name
    .replace(/^--/, "")
    .replace(/[-_]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

/** The variables grouped as sections: those sharing a first word ("--card-bg", "--card-radius")
 *  go under it, the rest under the artboard's own heading (""). Order is kept. */
export function tweakSections<T extends { name: string }>(
  vars: T[],
): { section: string; vars: T[] }[] {
  const word = (v: T) => v.name.replace(/^--/, "").split(/[-_]/)[0];
  const counts = new Map<string, number>();
  for (const v of vars) counts.set(word(v), (counts.get(word(v)) ?? 0) + 1);
  const out: { section: string; vars: T[] }[] = [];
  for (const v of vars) {
    const section =
      (counts.get(word(v)) ?? 0) > 1 && vars.length > 3 ? word(v) : "";
    const group =
      out.find((g) => g.section === section) ??
      out[out.push({ section, vars: [] }) - 1];
    group.vars.push(v);
  }
  return out;
}
