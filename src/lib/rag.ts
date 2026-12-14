import { invoke } from "@/lib/ipc";
import { AUTH_BASE, getToken } from "./auth";
import { getMergedSnapshot } from "./settingsRuntime";
import { DEFAULT_SETTINGS } from "./configSchema";
import { getRagConsent } from "./globalConfig";
import { privacySettings } from "./privacySettings";

export interface RagHit {
  path: string;
  startLine: number;
  endLine: number;
  /** 1 for a passage first by both its words and its meaning, lower further down. */
  score: number;
  /** Which index found it (code_search.rs). */
  via: "both" | "keywords" | "meaning";
  snippet: string;
}

export interface KeywordStats {
  files: number;
  chunks: number;
  changed: number;
}

export interface RagStats {
  chunks: number;
  files: number;
  model: string;
  dim: number;
  exists: boolean;
}

export interface RagConfig {
  enabled: boolean;
  embeddingModel: string;
  topK: number;
  maxFileSize: number;
  autoIndex: boolean;
  provider: "backend" | "mock";
}

export function ragConfig(): RagConfig {
  const snap = (getMergedSnapshot() as { rag?: Partial<RagConfig> }).rag ?? {};
  return { ...DEFAULT_SETTINGS.rag, ...snap } as RagConfig;
}

/**
 * Whether this project's text may go to the Nyxs service for semantic search: the user turned
 * it on in Settings › Privacy, for every project, and didn't leave this one out there. The
 * local mock provider sends nothing, so it always may.
 */
export async function ragServiceAllowed(workspace: string): Promise<boolean> {
  if (ragConfig().provider === "mock") return true;
  if (!(await privacySettings()).semanticSearch) return false;
  return (await getRagConsent(workspace)) !== "declined";
}

async function assertServiceAllowed(workspace: string): Promise<void> {
  if (!(await ragServiceAllowed(workspace))) {
    throw new Error(
      "Semantic search on the Nyxs service is off for this project (Settings › Privacy), so nothing was sent.",
    );
  }
}

/** Who turns text into vectors (src-tauri/src/rag/embed.rs). */
type EmbedService = { provider: "mock" } | { provider: "backend"; url: string; token: string; model: string };

/** Asked for again for each request: the session's token may be renewed, or the user sign out,
 *  halfway through a long pass. */
async function embedService(cfg: RagConfig): Promise<EmbedService> {
  if (cfg.provider === "mock") return { provider: "mock" };
  const token = await getToken();
  if (!token) {
    throw new Error("No hay sesión iniciada: el indexado RAG necesita autenticación.");
  }
  return { provider: "backend", url: `${AUTH_BASE}/api/embeddings`, token, model: cfg.embeddingModel };
}

export interface IndexProgress {
  phase: "collecting" | "embedding" | "storing" | "done";
  embedded: number;
  total: number;
}

export async function ragIndex(
  workspace: string,
  onProgress?: (p: IndexProgress) => void,
): Promise<RagStats> {
  await assertServiceAllowed(workspace);
  const cfg = ragConfig();
  onProgress?.({ phase: "collecting", embedded: 0, total: 0 });

  const model = `${cfg.provider}:${cfg.embeddingModel}`;
  // Texts and vectors stay in Rust (rag.rs): as JSON they froze the window. It says which batch
  // is next, so a pass ends with the page that runs it.
  const { pass, total } = await invoke<{ pass: number; total: number }>("rag_pass_start", {
    workspace,
    maxFileBytes: cfg.maxFileSize,
    model,
  });
  let embedded = 0;
  while (embedded < total) {
    embedded = await invoke<number>("rag_pass_embed", { workspace, pass, service: await embedService(cfg) });
    onProgress?.({ phase: "embedding", embedded, total });
  }

  onProgress?.({ phase: "storing", embedded, total });
  // Also with nothing new: the index follows files that moved or were deleted.
  const stats = await invoke<RagStats>("rag_pass_finish", { workspace, pass });
  onProgress?.({ phase: "done", embedded, total });
  return stats;
}

/** Brings the project's keyword index up to date. It is built on this PC from the files and
 *  nothing is sent anywhere, so it needs no consent (code_search.rs). */
export function ragSyncKeywords(workspace: string): Promise<KeywordStats> {
  return invoke<KeywordStats>("rag_keywords_sync", { workspace, maxFileBytes: ragConfig().maxFileSize });
}

/** The query's vector when the project has a semantic index it may use, else null: the words
 *  alone still find, also when the service fails. */
async function queryVector(workspace: string, query: string, cfg: RagConfig): Promise<number[] | null> {
  if (!(await ragServiceAllowed(workspace))) return null;
  const stats = await ragStats(workspace).catch(() => null);
  if (!stats?.chunks || stats.model !== `${cfg.provider}:${cfg.embeddingModel}`) return null;
  try {
    // Keys and passwords in the query are masked there, like those in the project's files.
    return await invoke<number[]>("rag_query_vector", { query, service: await embedService(cfg) });
  } catch (e) {
    console.warn("[rag] searching by words only:", e);
    return null;
  }
}

/**
 * Searches the project by the query's words and, where the project has a semantic index the
 * user allowed, by its meaning too, and returns the best passages of both. `path` keeps the
 * search to a folder, a file or a glob (`src/lib`, `*.tsx`).
 */
export async function ragQuery(workspace: string, query: string, topK?: number, path?: string): Promise<RagHit[]> {
  const cfg = ragConfig();
  const vector = await queryVector(workspace, query, cfg);
  return invoke<RagHit[]>("rag_code_search", {
    workspace,
    query,
    vector,
    topK: topK ?? cfg.topK,
    path: path?.trim() || null,
    maxFileBytes: cfg.maxFileSize,
  });
}

/** A note of the project's history (history_index.rs). */
export interface HistoryHit {
  kind: HistoryKind;
  /** The session's title, a memory's description or a commit's subject. */
  title: string;
  /** Milliseconds since 1970. */
  at: number;
  /** The session's id, or a commit's short hash. */
  session: string;
  snippet: string;
  score: number;
}

export const HISTORY_KINDS = ["session", "summary", "message", "memory", "commit"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

/** Searches the project's history by its words, on this PC: past sessions and their summaries,
 *  Claude Code's memories and the commits. */
export function ragHistoryQuery(workspace: string, query: string, topK?: number, kind?: HistoryKind): Promise<HistoryHit[]> {
  return invoke<HistoryHit[]>("rag_history_search", { workspace, query, topK: topK ?? ragConfig().topK, kind: kind ?? null });
}

/** A hit of a search in several projects, with the project it is from. */
export type ProjectHistoryHit = HistoryHit & { workspace: string };

/** The same search in several projects at once; `skipped` are those it couldn't read. */
export function ragHistoryQueryAll(workspaces: string[], query: string, topK?: number, kind?: HistoryKind): Promise<{ hits: ProjectHistoryHit[]; skipped: string[] }> {
  return invoke("rag_history_search_all", { workspaces, query, topK: topK ?? ragConfig().topK, kind: kind ?? null });
}

export function ragStats(workspace: string): Promise<RagStats> {
  return invoke<RagStats>("rag_stats", { workspace });
}
