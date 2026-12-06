import { HISTORY_KINDS, ragHistoryQuery, ragQuery, type HistoryHit, type HistoryKind, type RagHit } from "@/lib/rag";
import { isReadDenied, loadFileRules } from "@/lib/permissions";
import { settingsSnapshotFor } from "@/lib/settingsRuntime";
import { truncateForTool } from "@/tools/limits";
import { HISTORY_SEARCH_TOOL_NAME, RETRIEVE_CONTEXT_TOOL_NAME } from "@/tools/toolNames";

/** What the code search tool does, for the built-in models (`retrieve_context`) and the CLI
 *  agents (`search_code` on the nyxs-search MCP server). */
export const CODE_SEARCH_DESCRIPTION = `Search this project's code by name and by meaning at once. Returns the passages that match best (path, line range and the code), best first: found by their words (exact names such as normalizeProject or rag_search, and the words inside them) and, when the project has a semantic index, by what the code does.

Use it to find where something is implemented, defined or used when you don't know the file: "where is a session's effort saved", "normalizeProject", "retry after a rate limit". Then Read the most promising paths. For every exact occurrence of a literal string or a regex, use Grep instead; when you already know the file, just Read it.

Input: \`query\`; optional \`limit\` (how many passages, default from settings) and \`path\`, a folder, file or glob to search within ("src/lib", "*.tsx", "src/**/*.rs").`;

export interface CodeSearchInput {
  query: string;
  limit?: number;
  path?: string;
}

const VIA: Record<RagHit["via"], string> = { both: "name + meaning", keywords: "name", meaning: "meaning" };

/** Whether a deny rule of the folder's settings keeps the agent from reading a project file
 *  (`rel`, as the search returns it), as for what Grep finds. */
export function deniedReadIn(workspace: string): (rel: string) => boolean {
  const rules = loadFileRules(settingsSnapshotFor(workspace).merged);
  const root = workspace.replace(/[\\/]+$/, "");
  return (rel) => isReadDenied({ file_path: rel, resolved_path: `${root}/${rel}`, project_path: rel }, rules);
}

/** The search's passages as the agent reads them, leaving out the files it may not read. */
export async function searchCodeText(workspace: string, input: CodeSearchInput, hidden: (rel: string) => boolean): Promise<string> {
  const query = input.query.trim();
  if (!query) return "Give a query: a name, or words for what the code does.";
  const hits = (await ragQuery(workspace, query, input.limit, input.path)).filter((h) => !hidden(h.path));
  if (!hits.length) {
    return `Nothing found for "${query}"${input.path ? ` in ${input.path}` : ""}. Try other words or a name, or Grep for an exact pattern.`;
  }
  const out = hits.map((h, i) => `## ${i + 1}. ${h.path}:${h.startLine}-${h.endLine}  (${VIA[h.via]})\n${h.snippet}`).join("\n\n");
  return truncateForTool(RETRIEVE_CONTEXT_TOOL_NAME, out);
}

/** What the history search tool does, for every agent (`search_history`). */
export const HISTORY_SEARCH_DESCRIPTION = `Search what happened before in this project: past sessions (what was asked and answered, their titles, goals, summaries and wrap-ups), Claude Code's compaction summaries, the memories saved for the project and its commit messages. Returns the best matches with their kind, date and session, recent ones first among equals.

Use it when the user refers to earlier work ("how did we fix X last time", "what did we decide about Y", "when did Z change"), and before redoing something that may have been done or decided already. It finds by words, not by meaning: use the names and words the work would have used, in the language it was done in. To read a whole Nyxs session it names, use read_session with its id.

Input: \`query\`; optional \`limit\` and \`kind\`: session, summary, message, memory or commit.`;

export interface HistorySearchInput {
  query: string;
  limit?: number;
  kind?: string;
}

const day = (ms: number) => (ms > 0 ? new Date(ms).toISOString().slice(0, 10) : "undated");

function historyHeading(h: HistoryHit): string {
  switch (h.kind) {
    case "commit":
      return `commit ${h.session} · ${day(h.at)} · ${h.title}`;
    case "memory":
      return `memory · ${day(h.at)} · ${h.title}`;
    default:
      return `${h.kind} · ${day(h.at)} · session "${h.title || "untitled"}" (${h.session})`;
  }
}

/** The history search's matches as the agent reads them. */
export async function searchHistoryText(workspace: string, input: HistorySearchInput): Promise<string> {
  const query = input.query.trim();
  if (!query) return "Give a query: the names and words the earlier work would have used.";
  const kind = (HISTORY_KINDS as readonly string[]).includes(input.kind ?? "") ? (input.kind as HistoryKind) : undefined;
  if (input.kind && !kind) return `Unknown kind "${input.kind}": use one of ${HISTORY_KINDS.join(", ")}.`;
  const hits = await ragHistoryQuery(workspace, query, input.limit, kind);
  if (!hits.length) return `Nothing in this project's history matches "${query}"${kind ? ` (${kind})` : ""}. Try other words, or the language the work was done in.`;
  const out = hits.map((h, i) => `## ${i + 1}. ${historyHeading(h)}\n${h.snippet}`).join("\n\n");
  return truncateForTool(HISTORY_SEARCH_TOOL_NAME, out);
}
