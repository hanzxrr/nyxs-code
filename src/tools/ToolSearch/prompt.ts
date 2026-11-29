export const DEFER_THRESHOLD = 8;

export interface DeferredToolInfo {
  name: string;
  summary: string;
  /** Tools of one family (the video editor's) are listed together on one line, by name only. */
  group?: string;
}

/** A tool's description cut to its first sentence, for the deferred-tools list. */
export function catalogSummary(description: string, max = 160): string {
  const flat = description.replace(/\s+/g, " ").trim();
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(flat)?.[1] ?? flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

function tokenize(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1);
}

export function rankDeferredTools(catalog: DeferredToolInfo[], query: string, max: number): DeferredToolInfo[] {
  const q = (query ?? "").trim();
  if (!q) return [];

  if (/^select:/i.test(q)) {
    const want = new Set(
      q.slice(q.indexOf(":") + 1).split(",").map((s) => s.trim()).filter(Boolean),
    );
    return catalog.filter((c) => want.has(c.name)).slice(0, max);
  }

  const qt = tokenize(q);
  if (!qt.length) return [];
  const scored = catalog
    .map((c) => {
      const lname = c.name.toLowerCase();
      const hay = new Set(tokenize(`${c.name} ${c.summary}`));
      let s = 0;
      for (const t of qt) {
        if (hay.has(t)) s += 2;
        if (lname.includes(t)) s += 3;
      }
      return { c, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.name.length - b.c.name.length);
  return scored.slice(0, max).map((x) => x.c);
}

export function getToolSearchDescription(catalog: DeferredToolInfo[]): string {
  const lines: string[] = [];
  const groups = new Map<string, string[]>();
  for (const c of catalog) {
    if (!c.group) {
      lines.push(`- ${c.name}${c.summary ? `: ${c.summary}` : ""}`);
      continue;
    }
    const names = groups.get(c.group);
    if (names) names.push(c.name);
    else groups.set(c.group, [c.name]);
  }
  for (const [group, names] of groups) lines.push(`- ${group} (${names.length} tools): ${names.join(", ")}`);
  const list = lines.join("\n");
  return (
    `Search and ACTIVATE deferred tools on demand. To save context, the ${catalog.length} tools ` +
    `below (less common built-in tools and MCP tools) are listed by name and a short summary — their input schemas ` +
    `are NOT loaded up front, so calling one before activating it fails. Call ToolSearch with ` +
    `keywords for what you need (or "select:Name1,Name2" for exact names); the matching tools stay ` +
    `callable for the rest of the conversation.\n\n` +
    `Deferred tools:\n${list}`
  );
}
