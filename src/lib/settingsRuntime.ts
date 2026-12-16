import { invoke } from "@/lib/ipc";
import { userSettingsFile, projectSettingsFile, projectLocalSettingsFile } from "@/lib/paths";
import { getProjectConfig, loadGlobalConfig, trustWorkspace, updateProjectConfig, type ProjectConfig } from "@/lib/globalConfig";
import { blockWrites, isWriteBlocked, readJsonFile, writeJsonFile } from "@/lib/safeJsonFile";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";

const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type SettingsSource = "user" | "project" | "local";

export const SOURCE_PRECEDENCE: SettingsSource[] = ["user", "project", "local"];

export interface NyxsSettings {
  permissionMode?: PermissionMode;
  outputStyle?: string;
  model?: string;
  env?: Record<string, string>;
  permissions?: {
    allow?: string[];
    deny?: string[];
    ask?: string[];
    skipByDefault?: boolean;
  };
  memory?: {
    paths?: string[];
  };
  [key: string]: unknown;
}

export const PROJECT_FORBIDDEN_KEYS: readonly string[] = [
  "permissions.skipByDefault",
  "memory.paths",
];

export const PROJECT_TRUST_GATED_KEYS: readonly string[] = [
  "permissions.allow",
  // The mode a new chat starts in (workspace.ts settingsDefaultMode).
  "permissions.defaultMode",
  "allowPermissionBypass",
  "allowComputerUse",
  // Its commands run after every Edit/Write (formatters.ts).
  "format",
  "hooks",
  "diagnostics.rules",
  "mcpServers",
  "env",
  "enabledPlugins",
  "marketplaces",
  "cleanupPeriodDays",
  // Loads the user's claude.ai connectors into a Claude Code run (claudeCode.ts).
  "claudeAiConnectors",
  // Uses up more of the user's plan.
  "claudeCodeFullContext",
  "claudeCodeCompactWindow",
  // Turn on the built-in browser and the video editor for the agent when the user turned them off.
  "allowPreview",
  "allowVideoTools",
];

const UNTRUSTED_SOURCES: readonly SettingsSource[] = ["project", "local"];

/**
 * A project's own Claude Code config, which the `claude` CLI loads by itself when a chat runs on
 * Claude Code (hooks, statusLine and the helpers run shell commands; env can point it at another
 * server with the user's token). It only counts for trust: nothing of it is merged into Nyxs'
 * settings, and an untrusted folder's runs start without it (`untrustedProject` in claudeCode.ts).
 */
export type ClaudeConfigSource = "claudeProject" | "claudeLocal" | "mcpJson";

const CLAUDE_CONFIG_FILES: Record<ClaudeConfigSource, string> = {
  claudeProject: ".claude/settings.json",
  claudeLocal: ".claude/settings.local.json",
  mcpJson: ".mcp.json",
};

const CLAUDE_CONFIG_SOURCES = Object.keys(CLAUDE_CONFIG_FILES) as ClaudeConfigSource[];

const isClaudeSource = (source: string): source is ClaudeConfigSource => Object.hasOwn(CLAUDE_CONFIG_FILES, source);

export const CLAUDE_TRUST_GATED_KEYS: readonly string[] = [
  "hooks",
  "permissions.allow",
  "permissions.defaultMode",
  "env",
  "apiKeyHelper",
  "statusLine",
  "otelHeadersHelper",
  "awsAuthRefresh",
  "awsCredentialExport",
  "enableAllProjectMcpServers",
  "enabledMcpjsonServers",
  "enabledPlugins",
  "extraKnownMarketplaces",
];

const MCP_JSON_GATED_KEYS: readonly string[] = ["mcpServers"];

export type ProjectLayers = Partial<Record<SettingsSource, NyxsSettings>>;

/** A folder's files as read: Nyxs' layers and the Claude Code config that only counts for trust. */
export type TrustLayers = Partial<Record<SettingsSource | ClaudeConfigSource, NyxsSettings>>;

export interface TrustFinding {
  key: string;
  detail: string;
}

export interface ProjectTrustState {
  workspace: string;
  digest: string;
  status: "trusted" | "untrusted" | "changed";
  findings: TrustFinding[];
}

let rawPerSource: TrustLayers = {};
let perSource: ProjectLayers = {};
let mergedCache: NyxsSettings | null = null;
let loaded = false;
let workspace: string | null = null;
let trustState: ProjectTrustState | null = null;
let projectTrusted = true;
/** Each file's stamp when last read, to notice it changed on disk. */
const stamps = new Map<string, FileStamp>();
let generation = 0;

const listeners = new Set<() => void>();

/** Every file a folder's settings and trust are read from. */
const READ_SOURCES: readonly (SettingsSource | ClaudeConfigSource)[] = [...SOURCE_PRECEDENCE, ...CLAUDE_CONFIG_SOURCES];
const PROJECT_READ_SOURCES: readonly (SettingsSource | ClaudeConfigSource)[] = [...UNTRUSTED_SOURCES, ...CLAUDE_CONFIG_SOURCES];

async function pathForSource(source: SettingsSource | ClaudeConfigSource, ws: string | null = workspace): Promise<string | null> {
  if (source === "user") return userSettingsFile();
  if (!ws) return null;
  if (source === "local") return projectLocalSettingsFile(ws);
  if (source === "project") return projectSettingsFile(ws);
  return `${ws.replace(/[\\/]+$/, "")}/${CLAUDE_CONFIG_FILES[source]}`;
}

/** The files {@link READ_SOURCES} reads for this folder (a folder-less window only has the user's). */
async function sourceFiles(ws: string | null): Promise<{ source: SettingsSource | ClaudeConfigSource; path: string }[]> {
  const found = await Promise.all(READ_SOURCES.map(async (source) => ({ source, path: await pathForSource(source, ws) })));
  return found.filter((f): f is { source: SettingsSource | ClaudeConfigSource; path: string } => f.path !== null);
}

/** A settings layer as read: `null` when there's none, `"unreadable"` when the file is there but
 *  couldn't be read or parsed (it's then blocked from being saved over; see safeJsonFile). */
async function readSettingsFile(path: string, source: SettingsSource | ClaudeConfigSource): Promise<NyxsSettings | null | "unreadable"> {
  // The user's file lives in ~/.nyxs, so a copy of it there is fine; a project's isn't.
  const read = await readJsonFile<NyxsSettings>(path, { backup: source === "user" });
  if (read.status === "unreadable") return "unreadable";
  if (read.status === "missing") return null;
  if (isPlainObject(read.value)) return read.value;
  blockWrites(path, "not a JSON object");
  return "unreadable";
}

async function fileMtime(path: string): Promise<number | null> {
  try {
    const ms = await invoke<number | null>("agent_file_mtime", { path });
    return ms ?? null;
  } catch {
    return null;
  }
}

/** What tells a settings file changed: its time and size (a save within the same millisecond, or
 *  on a disk with coarse times, still changes the size), `null` when it isn't there. */
type FileStamp = string | null;

/** The stamps of several files in one call; on an `ssh://` project, one trip to the machine. */
async function fileStamps(paths: string[]): Promise<FileStamp[]> {
  if (!paths.length) return [];
  try {
    const got = await invoke<({ mtime: number; size: number } | null)[]>("agent_file_stamps", { paths });
    return paths.map((_, i) => {
      const s = got?.[i];
      return s ? `${s.mtime}:${s.size}` : null;
    });
  } catch {
    return paths.map(() => null);
  }
}

async function fileStamp(path: string): Promise<FileStamp> {
  return (await fileStamps([path]))[0];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepMerge<T extends Record<string, unknown>>(a: T, b: T): T {
  const out: Record<string, unknown> = { ...a };
  for (const key of Object.keys(b)) {
    const bv = b[key];
    const av = out[key];
    if (isPlainObject(av) && isPlainObject(bv)) {
      out[key] = deepMerge(av, bv);
    } else {
      out[key] = bv;
    }
  }
  return out as T;
}

function dedupe(arr: unknown[]): unknown[] {
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const item of arr) {
    const key =
      item !== null && typeof item === "object"
        ? `o:${JSON.stringify(item)}`
        : `${typeof item}:${String(item)}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function mergeLayers(a: unknown, b: unknown): unknown {
  if (isPlainObject(a) && isPlainObject(b)) {
    const out: Record<string, unknown> = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (v === undefined) delete out[k];
      else if (k in out) out[k] = mergeLayers(out[k], v);
      else out[k] = v;
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) return dedupe([...a, ...b]);
  return b === undefined ? a : b;
}

function getPath(obj: unknown, dotted: string): unknown {
  let cur: unknown = obj;
  for (const part of dotted.split(".")) {
    if (!isPlainObject(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function stripPath(obj: Record<string, unknown>, dotted: string): void {
  const parts = dotted.split(".");
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]];
    if (!isPlainObject(next)) return;
    cur = next;
  }
  delete cur[parts[parts.length - 1]];
}

function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (isPlainObject(v)) return Object.keys(v).length === 0;
  return false;
}

export function sanitizeUntrustedLayer(layer: NyxsSettings, trusted: boolean): NyxsSettings {
  const clone = structuredClone(layer);
  for (const key of PROJECT_FORBIDDEN_KEYS) stripPath(clone, key);
  if (!trusted) for (const key of PROJECT_TRUST_GATED_KEYS) stripPath(clone, key);
  return clone;
}

export function pickGatedSettings(
  layer: NyxsSettings | undefined,
  keys: readonly string[] = PROJECT_TRUST_GATED_KEYS,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!layer) return out;
  for (const key of keys) {
    const v = getPath(layer, key);
    if (!isEmptyValue(v)) out[key] = v;
  }
  return out;
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Each untrusted file's gated values, by source; files with none are left out, so a folder
 *  without Claude Code config digests exactly as it did before that config counted. */
function gatedBySource(layers: TrustLayers): [SettingsSource | ClaudeConfigSource, Record<string, unknown>][] {
  const out: [SettingsSource | ClaudeConfigSource, Record<string, unknown>][] = [];
  for (const source of PROJECT_READ_SOURCES) {
    const keys = source === "mcpJson" ? MCP_JSON_GATED_KEYS : isClaudeSource(source) ? CLAUDE_TRUST_GATED_KEYS : PROJECT_TRUST_GATED_KEYS;
    const picked = pickGatedSettings(layers[source], keys);
    if (Object.keys(picked).length) out.push([source, picked]);
  }
  return out;
}

export async function digestGatedSettings(layers: TrustLayers): Promise<string> {
  const gated = Object.fromEntries(gatedBySource(layers));
  if (!Object.keys(gated).length) return "";
  return sha256Hex(stableStringify(gated));
}

function short(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function describeGatedValue(key: string, value: unknown): string[] {
  if (key === "hooks" && isPlainObject(value)) {
    const out: string[] = [];
    for (const [event, matchers] of Object.entries(value)) {
      for (const m of Array.isArray(matchers) ? matchers : []) {
        const hooks = isPlainObject(m) && Array.isArray(m.hooks) ? m.hooks : [];
        for (const h of hooks) {
          if (isPlainObject(h) && typeof h.command === "string") out.push(`${event}: ${short(h.command)}`);
          // Claude Code's hooks can also post to a URL.
          else if (isPlainObject(h) && typeof h.url === "string") out.push(`${event}: ${short(h.url)}`);
        }
      }
    }
    return out.length ? out : [short(JSON.stringify(value))];
  }
  const describeRules = (rules: unknown[]) =>
    rules.map((r) =>
      isPlainObject(r) && typeof r.command === "string" ? `${String(r.match ?? "*")} → ${short(r.command)}` : short(JSON.stringify(r)),
    );
  if (key === "diagnostics.rules" && Array.isArray(value)) return describeRules(value);
  // One row per formatter rule; turned on with only the built-in ones, it reads "true".
  if (key === "format" && isPlainObject(value)) {
    if (Array.isArray(value.rules) && value.rules.length) return describeRules(value.rules);
    if (value.enabled === true) return ["true"];
  }
  if (key === "mcpServers" && isPlainObject(value)) {
    return Object.entries(value).map(([name, cfg]) => {
      const target = isPlainObject(cfg) ? (cfg.url ?? [cfg.command, ...(Array.isArray(cfg.args) ? cfg.args : [])].filter(Boolean).join(" ")) : "";
      return target ? `${name}: ${short(String(target))}` : name;
    });
  }
  if (key === "env" && isPlainObject(value)) return Object.keys(value).map((k) => `${k}=…`);
  if (key === "statusLine" && isPlainObject(value) && typeof value.command === "string") return [short(value.command)];
  if (Array.isArray(value)) return value.map((v) => short(typeof v === "string" ? v : JSON.stringify(v)));
  return [short(typeof value === "string" ? value : JSON.stringify(value))];
}

export function describeGatedSettings(layers: TrustLayers): TrustFinding[] {
  const findings: TrustFinding[] = [];
  const seen = new Set<string>();
  for (const [source, picked] of gatedBySource(layers)) {
    // Claude Code's files are named, so they aren't taken for Nyxs' own settings.
    const file = isClaudeSource(source) ? CLAUDE_CONFIG_FILES[source] : null;
    for (const [name, value] of Object.entries(picked)) {
      const key = file ? `${file} · ${name}` : name;
      for (const detail of describeGatedValue(name, value)) {
        const id = `${key}\u0000${detail}`;
        if (seen.has(id)) continue;
        seen.add(id);
        findings.push({ key, detail });
      }
    }
  }
  return findings;
}

async function evaluateTrust(
  ws: string | null,
  layers: TrustLayers,
): Promise<{ trusted: boolean; state: ProjectTrustState | null }> {
  if (!ws) return { trusted: true, state: null };
  const digest = await digestGatedSettings(layers);
  if (!digest) return { trusted: true, state: null };
  const findings = describeGatedSettings(layers);
  const cfg: { trusted?: boolean; trustedSettingsHash?: string } = await getProjectConfig(ws).catch(() => ({}));
  if (cfg.trusted === true && cfg.trustedSettingsHash === digest) {
    return { trusted: true, state: { workspace: ws, digest, status: "trusted", findings } };
  }
  const status = cfg.trusted === true && typeof cfg.trustedSettingsHash === "string" ? "changed" : "untrusted";
  return { trusted: false, state: { workspace: ws, digest, status, findings } };
}

/** The settings one folder's turns run with: the merged value and each layer as applied (a
 *  project's untrusted keys stripped). */
export interface FolderSettings {
  merged: NyxsSettings;
  perSource: ProjectLayers;
  /** Whether the folder's project config, Nyxs' and Claude Code's, may apply: false while it
   *  has gated values the user hasn't trusted, or while it isn't known yet. */
  projectTrusted: boolean;
  /** A git worktree whose own Claude Code config isn't its project's (a branch changed it) nor
   *  trusted by itself: the CLI would load the worktree's, so `projectTrusted` is false. */
  worktreeTrust?: ProjectTrustState;
}

function effectiveSettings(raw: TrustLayers, trusted: boolean): FolderSettings {
  const effective: ProjectLayers = {};
  let merged: NyxsSettings = {};
  for (const source of SOURCE_PRECEDENCE) {
    const layer = raw[source];
    if (!layer) continue;
    const safe = UNTRUSTED_SOURCES.includes(source) ? sanitizeUntrustedLayer(layer, trusted) : layer;
    effective[source] = safe;
    merged = mergeLayers(merged, safe) as NyxsSettings;
  }
  return { merged, perSource: effective, projectTrusted: trusted };
}

function recomputeMerged(): NyxsSettings {
  const { merged, perSource: effective } = effectiveSettings(rawPerSource, projectTrusted);
  perSource = effective;
  mergedCache = merged;
  return merged;
}

async function allowUiAccess(ws: string | null): Promise<void> {
  if (!ws) return;
  try {
    await invoke("agent_allow_ui_path", { path: ws });
  } catch {
    return;
  }
}

async function readProjectLayers(ws: string): Promise<TrustLayers> {
  const layers: TrustLayers = {};
  if (!isTauri) return layers;
  await allowUiAccess(ws);
  await Promise.all(
    PROJECT_READ_SOURCES.map(async (source) => {
      const path = await pathForSource(source, ws);
      const data = path ? await readSettingsFile(path, source) : null;
      if (data && data !== "unreadable") layers[source] = data;
    }),
  );
  return layers;
}

export async function inspectProjectSettings(ws: string): Promise<{ digest: string; findings: TrustFinding[] }> {
  const layers = await readProjectLayers(ws);
  return { digest: await digestGatedSettings(layers), findings: describeGatedSettings(layers) };
}

/** The last save of each layer. A load or a poll that read the file before the save finished
 *  would put the old value back in memory: it takes the saved one instead. */
const saves = new Map<string, { seq: number; path: string; value: NyxsSettings; stamp: FileStamp }>();
let saveSeq = 0;

const layerKey = (source: SettingsSource, ws: string | null) => (source === "user" ? source : `${source}|${folderKey(ws)}`);

/** {@link evaluateTrust} of layers read since save number `since`, with the later saves applied. */
async function evaluateWithSaves(ws: string | null, layers: TrustLayers, seenStamps: Map<string, FileStamp>, since: number) {
  for (;;) {
    const seen = saveSeq;
    for (const source of SOURCE_PRECEDENCE) {
      const save = saves.get(layerKey(source, ws));
      if (!save || save.seq <= since) continue;
      layers[source] = save.value;
      seenStamps.set(save.path, save.stamp);
    }
    const trust = await evaluateTrust(ws, layers);
    if (seen === saveSeq) return trust;
  }
}

async function loadAllSources(): Promise<void> {
  if (!isTauri) {
    rawPerSource = {};
    trustState = null;
    projectTrusted = true;
    loaded = true;
    recomputeMerged();
    return;
  }
  const gen = generation;
  const ws = workspace;
  const since = saveSeq;
  const next: TrustLayers = {};
  const nextStamps = new Map<string, FileStamp>();
  await allowUiAccess(ws);
  const files = await sourceFiles(ws);
  // Stamped before they're read: a file that changes in between reads again on the next poll.
  const now = await fileStamps(files.map((f) => f.path));
  await Promise.all(
    files.map(async ({ source, path }, i) => {
      const data = await readSettingsFile(path, source);
      if (data && data !== "unreadable") next[source] = data;
      nextStamps.set(path, now[i]);
    }),
  );
  const trust = await evaluateWithSaves(ws, next, nextStamps, since);
  if (gen !== generation) return;
  rawPerSource = next;
  trustState = trust.state;
  projectTrusted = trust.trusted;
  stamps.clear();
  for (const [k, v] of nextStamps) stamps.set(k, v);
  loaded = true;
  recomputeMerged();
}

let loadingPromise: Promise<void> | null = null;

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (!loadingPromise) {
    loadingPromise = loadAllSources().finally(() => {
      loadingPromise = null;
    });
  }
  await loadingPromise;
}

function notify(): void {
  for (const fn of [...listeners]) fn();
}

export function resetSettingsCache(): void {
  generation++;
  rawPerSource = {};
  perSource = {};
  mergedCache = null;
  trustState = null;
  projectTrusted = true;
  loaded = false;
  stamps.clear();
  forgetFolders();
  const load: Promise<void> = loadAllSources().finally(() => {
    if (loadingPromise === load) loadingPromise = null;
  });
  // Shared with ensureLoaded, which used to start a second read of every file meanwhile.
  loadingPromise = load;
  void load.then(notify);
}

export function setSettingsWorkspace(next: string | null): void {
  if (next === workspace) return;
  // A turn still running in the folder being left keeps its settings without reading them again.
  const leaving = loaded ? { key: folderKey(workspace), settings: openFolderSettings() } : null;
  const user = rawPerSource.user;
  workspace = next;
  resetSettingsCache();
  if (leaving) folderCache.set(leaving.key, { settings: leaving.settings, at: Date.now() });
  // The user's layer is the same in every folder: its deny rules stay on while the new folder's
  // layers load (seconds on an ssh:// project), instead of no settings at all.
  if (user) {
    rawPerSource = { user };
    recomputeMerged();
  }
}

/** One spelling per folder: `\` as `/`, no trailing slash, and case-insensitive for a Windows
 *  path (an ssh:// one keeps its case). */
function folderKey(ws: string | null): string {
  if (!ws) return "";
  const k = ws.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-zA-Z]:\//.test(k) ? k.toLowerCase() : k;
}

const sameFolder = (a: string | null, b: string | null) => folderKey(a) === folderKey(b);

function openFolderSettings(): FolderSettings {
  // Until the folder's files are read its trust isn't known, so it doesn't count as trusted.
  return { merged: mergedCache ?? recomputeMerged(), perSource, projectTrusted: loaded ? projectTrusted : workspace === null };
}

// Other folders' settings, for turns running outside the open folder. As fresh as the open
// folder's poll; cleared when the user's layer or a trust decision changes.
const folderCache = new Map<string, { settings: FolderSettings; at: number }>();
const folderLoads = new Map<string, Promise<FolderSettings>>();
let folderEpoch = 0;

/** Drops what's known of the other folders, and what a load already under way would leave. */
function forgetFolders(): void {
  folderEpoch++;
  folderCache.clear();
  folderLoads.clear();
}

/** The project a folder's settings come from: itself, or the main checkout of a git worktree. */
const folderProjects = new Map<string, Promise<string>>();

/**
 * The settings a turn working in `ws` runs with: the user's layer and that folder's project
 * layers, trusted or not as that project is. `undefined` means the open folder. A git worktree
 * (a session's own) gets its project's settings and trust.
 */
export async function settingsFor(ws: string | null | undefined): Promise<FolderSettings> {
  await ensureLoaded();
  if (ws === undefined || sameFolder(ws, workspace)) return openFolderSettings();
  const key = folderKey(ws);
  const hit = folderCache.get(key);
  if (hit && Date.now() - hit.at < POLL_MS) return hit.settings;
  let load = folderLoads.get(key);
  if (!load) {
    const started = loadFolderSettings(ws).finally(() => {
      if (folderLoads.get(key) === started) folderLoads.delete(key);
    });
    load = started;
    folderLoads.set(key, started);
  }
  return load;
}

/** {@link settingsFor} without waiting: what's known now (never nothing: the user's layer at
 *  least), refreshed in the background when it's old. */
export function settingsSnapshotFor(ws: string | null | undefined): FolderSettings {
  if (ws === undefined || sameFolder(ws, workspace)) {
    if (!loaded) void ensureLoaded().then(notify);
    return openFolderSettings();
  }
  const hit = folderCache.get(folderKey(ws));
  if (!hit || Date.now() - hit.at >= POLL_MS) void settingsFor(ws).catch(() => undefined);
  return hit?.settings ?? { ...effectiveSettings(rawPerSource.user ? { user: rawPerSource.user } : {}, true), projectTrusted: ws === null };
}

/** Whether {@link settingsSnapshotFor} already has that folder's own settings, not a stand-in. */
export function settingsKnownFor(ws: string | null | undefined): boolean {
  if (ws === undefined || sameFolder(ws, workspace)) return loaded;
  return folderCache.has(folderKey(ws));
}

async function loadFolderSettings(ws: string | null): Promise<FolderSettings> {
  const epoch = folderEpoch;
  const project = ws ? await projectOfFolder(ws) : null;
  let layers: TrustLayers;
  let settings: FolderSettings;
  if (project !== null && sameFolder(project, workspace)) {
    layers = rawPerSource;
    settings = openFolderSettings();
  } else {
    layers = {
      ...(rawPerSource.user ? { user: rawPerSource.user } : {}),
      ...(project ? await readProjectLayers(project) : {}),
    };
    settings = effectiveSettings(layers, (await evaluateTrust(project, layers)).trusted);
  }
  if (ws !== null && project !== null && !sameFolder(ws, project) && settings.projectTrusted) {
    const worktreeTrust = await worktreeConfigTrust(ws, project, layers);
    if (worktreeTrust) settings = { ...settings, projectTrusted: false, worktreeTrust };
  }
  if (ws !== null && epoch === folderEpoch) folderCache.set(folderKey(ws), { settings, at: Date.now() });
  return settings;
}

/** A worktree's own Claude Code config when it has some its project doesn't, and the user hasn't
 *  trusted it. A file the worktree lacks (the untracked settings.local.json) is fine. */
async function worktreeConfigTrust(ws: string, project: string, projectLayers: TrustLayers): Promise<ProjectTrustState | null> {
  const own = await readProjectLayers(ws);
  const theirs = new Map(gatedBySource(projectLayers));
  const changed: TrustLayers = {};
  for (const [source, picked] of gatedBySource(own)) {
    if (isClaudeSource(source) && stableStringify(picked) !== stableStringify(theirs.get(source) ?? {})) changed[source] = own[source];
  }
  const digest = await digestGatedSettings(changed);
  if (!digest || (await isConfigTrusted(project, digest))) return null;
  return { workspace: project, digest, status: "changed", findings: describeGatedSettings(changed) };
}

/** The project's entry in nyxs.json, however its path is spelled there. */
async function projectEntry(project: string): Promise<[string, ProjectConfig]> {
  const projects = (await loadGlobalConfig()).projects;
  const key = Object.hasOwn(projects, project) ? project : (Object.keys(projects).find((k) => sameFolder(k, project)) ?? project);
  return [key, projects[key] ?? {}];
}

/** Whether the user trusted config read from `ws` (or its project) with this digest, apart from
 *  the settings `trustedSettingsHash` covers: a worktree's, or an agent CLI's own files. */
export async function isConfigTrusted(ws: string, digest: string): Promise<boolean> {
  const [, entry] = await projectEntry(await projectOfFolder(ws));
  return entry.trusted === true && Array.isArray(entry.trustedConfigs) && entry.trustedConfigs.includes(digest);
}

/** Different branches have different config: the last few trusted are kept. */
const MAX_TRUSTED_CONFIGS = 20;

export async function trustConfig(ws: string, digest: string): Promise<void> {
  const [key, entry] = await projectEntry(await projectOfFolder(ws));
  const others = (Array.isArray(entry.trustedConfigs) ? entry.trustedConfigs : []).filter((d) => d !== digest);
  await updateProjectConfig(key, { trusted: true, trustedConfigs: [...others, digest].slice(-MAX_TRUSTED_CONFIGS) });
  forgetFolders();
}

/**
 * Whether code that lives in the folder may run on its own: linters and formatters load the
 * repo's config and its node_modules, and language servers its build scripts. Only once the user
 * has trusted the folder (asked when it's opened) or, for a git worktree, its project.
 * `projectTrusted` doesn't tell: it's also true for a folder with no settings to trust.
 */
export async function folderCodeTrusted(ws: string): Promise<boolean> {
  try {
    const [, entry] = await projectEntry(await projectOfFolder(ws));
    return entry.trusted === true;
  } catch {
    return false;
  }
}

function projectOfFolder(ws: string): Promise<string> {
  const key = folderKey(ws);
  let found = folderProjects.get(key);
  if (!found) {
    found = findProject(ws);
    folderProjects.set(key, found);
  }
  return found;
}

/** A git worktree's `.git` is a file pointing into its main checkout's `.git/worktrees/`: its
 *  project is that checkout, spelled as the trust decisions in nyxs.json spell it. */
async function findProject(ws: string): Promise<string> {
  await allowUiAccess(ws);
  const dotGit = await invoke<string | null>("agent_read_text", { path: `${ws.replace(/[\\/]+$/, "")}/.git` }).catch(() => null);
  const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(dotGit ?? "")?.[1];
  const main = gitdir ? /^(.*?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(gitdir)?.[1] : undefined;
  if (!main) return ws;
  // On a remote machine the pointer is a path there: keep the ssh://host in front.
  const host = /^ssh:\/\/[^/]+/.exec(ws)?.[0];
  const project = host && !main.startsWith("ssh://") ? `${host}${main.startsWith("/") ? "" : "/"}${main}` : main;
  const known = [workspace, ...Object.keys((await loadGlobalConfig().catch(() => null))?.projects ?? {})];
  return known.find((k) => k !== null && sameFolder(k, project)) ?? project;
}

export async function getMergedSettings(): Promise<NyxsSettings> {
  await ensureLoaded();
  return mergedCache ?? recomputeMerged();
}

export async function getSettingsForSource(
  source: SettingsSource,
): Promise<NyxsSettings> {
  await ensureLoaded();
  return rawPerSource[source] ?? {};
}

/** Whether that layer's file is there but couldn't be read, so it can't be saved this run. */
export async function isSettingsSourceUnreadable(source: SettingsSource): Promise<boolean> {
  await ensureLoaded();
  const path = await pathForSource(source);
  return path !== null && isWriteBlocked(path);
}

export function getPerSourceSnapshot(): ProjectLayers {
  return perSource;
}

/** The open folder's settings now. While a folder loads, the user's layer (kept from the folder
 *  before) rather than none. */
export function getMergedSnapshot(): NyxsSettings {
  if (!loaded) void ensureLoaded().then(notify);
  return mergedCache ?? EMPTY;
}

export function getProjectTrustSnapshot(): ProjectTrustState | null {
  return trustState;
}

export async function trustProjectSettings(ws: string, digest: string): Promise<void> {
  await trustWorkspace(ws, digest);
  forgetFolders();
  if (ws !== workspace) return;
  const gen = generation;
  const trust = await evaluateTrust(ws, rawPerSource);
  if (gen !== generation) return;
  trustState = trust.state;
  projectTrusted = trust.trusted;
  recomputeMerged();
  notify();
}

const EMPTY: NyxsSettings = {};

/** What to change in a layer: only the keys that change, deep-merged into it (`undefined` removes
 *  one, a list replaces the one there). A function gets the layer as it is on disk, for a change
 *  that depends on it (adding to a list). */
export type SettingsChange = Partial<NyxsSettings> | ((current: NyxsSettings) => Partial<NyxsSettings>);

const saveQueues = new Map<string, Promise<unknown>>();

/** Runs the jobs that write one layer's file one after the other. */
function queueSave<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (saveQueues.get(key) ?? Promise.resolve()).then(job);
  const settled = run.catch(() => undefined);
  saveQueues.set(key, settled);
  void settled.then(() => {
    if (saveQueues.get(key) === settled) saveQueues.delete(key);
  });
  return run;
}

/**
 * Changes a settings layer, and is the only way the app writes one. Saves go one at a time, each
 * over what the file holds by then, so keys edited by hand or saved a moment ago are kept. Throws,
 * changing nothing, when the file can't be read.
 */
export function updateSettingsForSource(source: SettingsSource, change: SettingsChange): Promise<NyxsSettings> {
  // The folder open now: the user may have moved to another one by the time the save runs.
  const ws = workspace;
  return queueSave(layerKey(source, ws), () => saveLayer(source, ws, change));
}

/** Creates the user's settings.json, empty, when there's none to open. */
export function ensureUserSettingsFile(): Promise<void> {
  return queueSave(layerKey("user", null), async () => {
    const path = await userSettingsFile();
    if (isTauri && (await readSettingsFile(path, "user")) === null) await writeJsonFile(path, {});
  });
}

const MAX_SAVE_TRIES = 3;

/** Applies a change to the file itself, again when something else writes it meanwhile. */
async function changeFile(path: string, source: SettingsSource, change: SettingsChange): Promise<{ before: NyxsSettings; after: NyxsSettings }> {
  for (let attempt = 1; ; attempt++) {
    const expectedMtime = await fileMtime(path);
    const read = await readSettingsFile(path, source);
    const before = read === "unreadable" || read === null ? {} : read;
    const after = read === "unreadable" ? {} : applyChange(before, change);
    try {
      // Throws, before anything changes in memory, when the file couldn't be read.
      await writeJsonFile(path, after, { expectedMtime });
      return { before, after };
    } catch (e) {
      if (read === "unreadable" || attempt === MAX_SAVE_TRIES || (await fileMtime(path)) === expectedMtime) throw e;
    }
  }
}

/** The layer as its file will read: without the keys the change removes. */
function applyChange(current: NyxsSettings, change: SettingsChange): NyxsSettings {
  const patch = typeof change === "function" ? change(current) : change;
  return JSON.parse(JSON.stringify(deepMerge(current, patch as NyxsSettings))) as NyxsSettings;
}

async function saveLayer(source: SettingsSource, ws: string | null, change: SettingsChange): Promise<NyxsSettings> {
  await ensureLoaded();
  const path = await pathForSource(source, ws);
  if (!path) {
    throw new Error(
      `No se puede escribir settings de '${source}': no hay carpeta de trabajo abierta.`,
    );
  }
  let before = rawPerSource[source] ?? {};
  let after: NyxsSettings;
  if (isTauri) {
    ({ before, after } = await changeFile(path, source, change));
    const stamp = await fileStamp(path);
    saves.set(layerKey(source, ws), { seq: ++saveSeq, path, value: after, stamp });
    if (source === "user" || sameFolder(ws, workspace)) stamps.set(path, stamp);
  } else {
    after = applyChange(before, change);
  }
  if (source === "user" || !ws) {
    rawPerSource = { ...rawPerSource, [source]: after };
  } else {
    await applyProjectSave(source, ws, before, after);
  }
  forgetFolders();
  recomputeMerged();
  notify();
  return after;
}

/** A saved project layer, in memory and in the project's trust: the user's own change to a
 *  trusted project keeps it trusted. */
async function applyProjectSave(source: SettingsSource, ws: string, before: NyxsSettings, after: NyxsSettings): Promise<void> {
  const layers = loaded && sameFolder(ws, workspace) ? rawPerSource : await readProjectLayers(ws);
  // Judged on the file as it was just read, not as last polled: hooks a `git pull` brought in
  // since then must not become trusted along with the user's change.
  const wasTrusted = (await evaluateTrust(ws, { ...layers, [source]: before })).trusted;
  const digest = await digestGatedSettings({ ...layers, [source]: after });
  if (wasTrusted && digest) await trustWorkspace(ws, digest);
  if (!sameFolder(ws, workspace)) return;
  rawPerSource = { ...rawPerSource, [source]: after };
  for (;;) {
    const seen = rawPerSource;
    const trust = await evaluateTrust(ws, seen);
    if (!sameFolder(ws, workspace)) return;
    // A poll brought in another layer meanwhile: that one counts too.
    if (seen !== rawPerSource) continue;
    trustState = trust.state;
    projectTrusted = trust.trusted;
    return;
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollPaused = false;
const POLL_MS = 10_000;

export function setSettingsPollPaused(paused: boolean): void {
  pollPaused = paused;
}

export async function pollForChanges(): Promise<void> {
  if (!isTauri || !loaded || pollPaused) return;
  const gen = generation;
  const ws = workspace;
  const since = saveSeq;
  const next: TrustLayers = { ...rawPerSource };
  let changed = false;
  // Claude Code's files too: a hook added to .claude/settings.json asks for trust again. All of
  // them in one call; then only the ones that changed are read.
  const files = await sourceFiles(ws);
  const now = await fileStamps(files.map((f) => f.path));
  for (const [i, { source, path }] of files.entries()) {
    if (stamps.get(path) !== now[i]) {
      stamps.set(path, now[i]);
      const data = await readSettingsFile(path, source);
      // A file saved mid-edit with a typo keeps its last good layer (its deny rules, hooks)
      // instead of dropping it until it's fixed.
      if (data === "unreadable") continue;
      if (data) next[source] = data;
      else delete next[source];
      changed = true;
    }
  }
  if (!changed) return;
  const trust = await evaluateWithSaves(ws, next, stamps, since);
  if (gen !== generation) return;
  rawPerSource = next;
  forgetFolders();
  trustState = trust.state;
  projectTrusted = trust.trusted;
  recomputeMerged();
  notify();
}

/** A hidden window skips the polls and looks once as soon as it shows again. */
const pollWhenShown = () => {
  if (!document.hidden) void pollForChanges();
};

function startWatcher(): void {
  if (pollTimer || !isTauri) return;
  pollTimer = setInterval(() => {
    if (!document.hidden) void pollForChanges();
  }, POLL_MS);
  document.addEventListener("visibilitychange", pollWhenShown);
}

function stopWatcher(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
    document.removeEventListener("visibilitychange", pollWhenShown);
  }
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  startWatcher();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stopWatcher();
  };
}
