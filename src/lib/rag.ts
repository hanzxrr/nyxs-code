import { invoke } from "@/lib/ipc";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { AUTH_BASE, getToken } from "./auth";
import { getMergedSnapshot } from "./settingsRuntime";
import { DEFAULT_SETTINGS } from "./configSchema";
import { getRagConsent } from "./globalConfig";
import { privacySettings } from "./privacySettings";

const http = tauriFetch as unknown as typeof fetch;

/** A chunk of the project where it is now (rag_store follows moved files and repeated text). */
interface Chunk {
  path: string;
  startLine: number;
  endLine: number;
  hash: string;
  /** Empty for a `known` chunk: its vector is already in the index. */
  text: string;
  /** Its path and the names it defines (chunker.rs), embedded before the text. */
  context?: string;
  known: boolean;
}

/** What is embedded for a chunk: its header, then its text. */
const embedded = (c: Chunk) => (c.context ? `${c.context}\n\n${c.text}` : c.text);

interface StoredInput {
  hash: string;
  vector: number[];
}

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

const MOCK_DIM = 256;

function mockEmbed(text: string): number[] {
  const v = new Array(MOCK_DIM).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    v[Math.abs(h) % MOCK_DIM] += 1;
  }
  return v;
}

async function embedTexts(
  texts: string[],
  cfg: RagConfig,
  inputType: "passage" | "query" = "passage",
): Promise<number[][]> {
  if (cfg.provider === "mock") {
    return texts.map(mockEmbed);
  }
  const token = await getToken();
  if (!token) {
    throw new Error("No hay sesión iniciada: el indexado RAG necesita autenticación.");
  }
  const res = await http(`${AUTH_BASE}/api/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ input: texts, model: cfg.embeddingModel, inputType }),
  });
  if (!res.ok) {
    throw new Error(
      `El backend de embeddings respondió ${res.status}. ` +
        `Verifica que /api/embeddings esté disponible o usa el proveedor "mock".`,
    );
  }
  const data = (await res.json()) as
    | { embeddings?: number[][] }
    | { data?: { embedding: number[] }[] };
  if ("embeddings" in data && Array.isArray(data.embeddings)) return data.embeddings;
  if ("data" in data && Array.isArray(data.data)) return data.data.map((d) => d.embedding);
  throw new Error("Respuesta de embeddings con formato inesperado.");
}

const EMBED_BATCH = 64;
/** How many new vectors are saved at a time: a batch that fails later loses only what came after
 *  the last save, not the whole pass. */
const STORE_EVERY = 512;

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
  // The chunks already indexed for this model come without their text. Where every chunk is
  // stays in Rust for this pass's saves, which then only carry the new vectors.
  const chunks: Chunk[] = await invoke("rag_collect_chunks", {
    workspace,
    maxFileBytes: cfg.maxFileSize,
    model,
  });

  const seen = new Set<string>();
  const todo = chunks.filter((c) => !c.known && !seen.has(c.hash) && seen.add(c.hash));

  const store = (newEntries: StoredInput[], done: boolean) =>
    invoke<RagStats>("rag_store", { workspace, model, newEntries, done });
  let pending: StoredInput[] = [];
  for (let i = 0; i < todo.length; i += EMBED_BATCH) {
    const batch = todo.slice(i, i + EMBED_BATCH);
    const vectors = await embedTexts(batch.map(embedded), cfg);
    batch.forEach((c, j) => pending.push({ hash: c.hash, vector: vectors[j] }));
    onProgress?.({ phase: "embedding", embedded: Math.min(i + batch.length, todo.length), total: todo.length });
    // The last vectors wait for the final save below.
    if (pending.length >= STORE_EVERY && i + EMBED_BATCH < todo.length) {
      await store(pending, false);
      pending = [];
    }
  }

  onProgress?.({ phase: "storing", embedded: todo.length, total: todo.length });
  // Also with nothing new: the index follows files that moved or were deleted.
  const stats = await store(pending, true);
  onProgress?.({ phase: "done", embedded: todo.length, total: todo.length });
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
    // Keys and passwords in the query are masked, like those in the project's files (secrets.rs).
    const text = await invoke<string>("rag_query_text", { query });
    const [vector] = await embedTexts([text], cfg, "query");
    return vector ?? null;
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
