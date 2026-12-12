export const DEFER_THRESHOLD = 8;

export interface DeferredToolInfo {
  name: string;
  summary: string;
  /** Tools of one MCP server, or of one family (the video editor's), share one line of the list. */
  group?: string;
}

/** A group this small is listed by name: that costs no more than describing it. */
const NAMED_GROUP_MAX = 3;
const MAX_TOPICS = 12;
const MAX_OTHER_MATCHES = 15;

const FILLER = new Set("a an and any as at by for from in into is it my of on or the to up with".split(" "));
/** Words of a tool's name that say what it does but not what it is about. */
const VERBS = new Set(
  "add apply batch before check create delete edit fetch find generate get id info list make manage new open query read remove run save search send set show start stop update write".split(" "),
);

/** A tool's description cut to its first sentence, for the deferred-tools list. */
export function catalogSummary(description: string, max = 160): string {
  const flat = description.replace(/\s+/g, " ").trim();
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(flat)?.[1] ?? flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

/** "videos" and "video" must match: the model searches without seeing the tools' names. */
function singular(word: string): string {
  if (word.length < 4 || !word.endsWith("s") || word.endsWith("ss")) return word;
  return word.slice(0, /(?:ch|sh|ss|x)es$/.test(word) ? -2 : -1);
}

function wordsOf(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !FILLER.has(t));
}

const tokenize = (s: string) => wordsOf(s).map(singular);

const compactName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The group a query names and nothing else ("vidIQ", "server:vidIQ"): its tools are listed, not activated. */
export function groupNamed(catalog: DeferredToolInfo[], query: string): string | undefined {
  const want = compactName((query ?? "").replace(/^\s*server:/i, ""));
  if (!want) return undefined;
  return catalog.find((c) => c.group && compactName(c.group) === want)?.group;
}

export function groupListing(catalog: DeferredToolInfo[], group: string): string {
  const tools = catalog.filter((c) => c.group === group);
  return (
    `${group} has ${tools.length} tools. None was activated: search again with "select:Name1,Name2" for the ones you need.\n\n` +
    tools.map((c) => c.name).join("\n")
  );
}

/** What else matched, so a search that activated the wrong tool is fixed with one `select:`. */
export function otherMatches(catalog: DeferredToolInfo[], query: string, hits: DeferredToolInfo[]): string {
  if (/^\s*select:/i.test(query)) return "";
  const shown = new Set(hits.map((h) => h.name));
  const rest = rankDeferredTools(catalog, query, hits.length + MAX_OTHER_MATCHES).filter((c) => !shown.has(c.name));
  return rest.length ? `\n\nAlso matched, not activated (use "select:"): ${rest.map((c) => c.name).join(", ")}` : "";
}

/** The subjects most of a group's tools are about, taken from their names. */
function topicsOf(group: string, tools: DeferredToolInfo[], summary: string): string[] {
  const known = new Set(tokenize(summary));
  const own = compactName(group);
  const count = new Map<string, number>();
  // Shown as the names write it ("analytics"), the shortest form when there are several.
  const written = new Map<string, string>();
  for (const { name } of tools) {
    const bare = name.replace(/^mcp__.+?__/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    const words = new Map(wordsOf(bare).map((w) => [singular(w), w]));
    for (const [word, form] of words) {
      if (VERBS.has(word) || known.has(word) || own.includes(word)) continue;
      const seen = written.get(word);
      if (!seen || form.length < seen.length) written.set(word, form);
      count.set(word, (count.get(word) ?? 0) + 1);
    }
  }
  // Ties in alphabetical order: the list is part of the cached prompt, so it can't vary.
  return [...count]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_TOPICS)
    .map(([word]) => written.get(word) ?? word);
}

function groupLine(group: string, tools: DeferredToolInfo[], summary: string): string {
  const head = `- ${group} (${tools.length} tool${tools.length === 1 ? "" : "s"})`;
  if (tools.length <= NAMED_GROUP_MAX) return `${head}: ${[summary, tools.map((c) => c.name).join(", ")].filter(Boolean).join(" ")}`;
  const topics = topicsOf(group, tools, summary);
  const about = [summary, topics.length ? `Topics: ${topics.join(", ")}.` : ""].filter(Boolean).join(" ");
  return about ? `${head}: ${about}` : head;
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

/** One line per MCP server or family (`groupSummaries` says what each is for), and one per tool
 *  that belongs to none. */
export function getToolSearchDescription(catalog: DeferredToolInfo[], groupSummaries: Record<string, string> = {}): string {
  const lines: string[] = [];
  const groups = new Map<string, DeferredToolInfo[]>();
  for (const c of catalog) {
    if (!c.group) {
      lines.push(`- ${c.name}${c.summary ? `: ${c.summary}` : ""}`);
      continue;
    }
    const tools = groups.get(c.group);
    if (tools) tools.push(c);
    else groups.set(c.group, [c]);
  }
  for (const [group, tools] of groups) lines.push(groupLine(group, tools, groupSummaries[group] ?? ""));
  return (
    `Search and ACTIVATE deferred tools on demand. To save context, the ${catalog.length} tools below ` +
    `(less common built-in tools and MCP tools) are not loaded up front, so calling one before activating it fails. ` +
    `Call ToolSearch with keywords for what you need (or "select:Name1,Name2" for exact names); the matching tools ` +
    `stay callable for the rest of the conversation.` +
    (groups.size
      ? ` A server or family is one line here: search its name plus the action ("github create issue"), or only its ` +
        `name to list all its tools. Search it before saying something can't be done.`
      : "") +
    `\n\nDeferred tools:\n${lines.join("\n")}`
  );
}
