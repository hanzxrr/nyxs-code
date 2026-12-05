import { useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { MEMORY_INDEX_PATH, PROJECT_GOAL_MAX, PROJECT_INSTRUCTIONS_MAX, PROJECT_MEMORY_MAX, PROJECT_NOTIFY, type Project, type ProjectNotify, type ProjectRepo } from "./types";
import { projectColorOf, projectIconOf } from "./projectLook";

// The user's projects, kept by the backend in the app's data folder (agent/project_hubs.rs), and
// their memories. One store for the whole app: the sidebar, the project page, the tools and the
// system prompts all read it.

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface State {
  projects: Project[];
  loaded: boolean;
}

let state: State = { projects: [], loaded: false };
const memories = new Map<string, string>();
const listeners = new Set<() => void>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A saved project as the app uses it, whatever an older or hand-edited file holds; null when
 *  it isn't one (no id or no coordinator). */
export function normalizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id).trim();
  const coordinatorChatId = str(r.coordinatorChatId).trim();
  if (!id || !coordinatorChatId) return null;
  const repos: ProjectRepo[] = (Array.isArray(r.repos) ? r.repos : [])
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const repo: ProjectRepo = {};
      if (str(o.path).trim()) repo.path = str(o.path).trim();
      if (str(o.gitUrl).trim()) repo.gitUrl = str(o.gitUrl).trim();
      if (str(o.branch).trim()) repo.branch = str(o.branch).trim();
      return repo;
    })
    .filter((x) => x.path || x.gitUrl);
  const d = (r.defaults ?? {}) as Record<string, unknown>;
  const effort = EFFORT_LEVELS.includes(d.effort as EffortLevel) ? (d.effort as EffortLevel) : undefined;
  return {
    id,
    name: str(r.name).trim() || id,
    createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
    repos,
    instructions: str(r.instructions).slice(0, PROJECT_INSTRUCTIONS_MAX),
    defaults: {
      ...(str(d.model) ? { model: str(d.model) } : {}),
      ...(effort ? { effort } : {}),
      where: d.where === "cloud" ? "cloud" : "local",
    },
    coordinatorChatId,
    memoryPath: str(r.memoryPath) || memoryPathOf(id),
    ...(Array.isArray(r.sessionFolders) ? { sessionFolders: r.sessionFolders.filter((f): f is string => typeof f === "string" && !!f) } : {}),
    ...(r.pinned === false ? { pinned: false } : {}),
    ...(typeof r.archivedAt === "number" && r.archivedAt > 0 ? { archivedAt: r.archivedAt } : {}),
    ...(PROJECT_NOTIFY.includes(r.notify as ProjectNotify) ? { notify: r.notify as ProjectNotify } : {}),
    ...(projectIconOf(r.icon) ? { icon: projectIconOf(r.icon) } : {}),
    ...(projectColorOf(r.color) ? { color: projectColorOf(r.color) } : {}),
    ...(str(r.goal).trim() ? { goal: str(r.goal).trim().slice(0, PROJECT_GOAL_MAX) } : {}),
    ...(r.paused === true ? { paused: true } : {}),
    ...(r.continueAfterLimits === false ? { continueAfterLimits: false } : {}),
  };
}

export const memoryPathOf = (id: string) => `project-hubs/${id}/MEMORY.md`;

/** The folder a project's sessions live in and its local threads branch from: its first local
 *  folder. */
export function projectFolder(p: Pick<Project, "repos"> | undefined | null): string | null {
  return p?.repos.find((r) => r.path)?.path ?? null;
}

export function newProjectId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `p-${Date.now().toString(36)}-${rand}`;
}

export function projectsSnapshot(): Project[] {
  return state.projects;
}

/** The projects were read: until then a project missing from the list may only be unread. */
export const projectsLoaded = () => state.loaded;

export function projectById(id: string | undefined | null): Project | undefined {
  return id ? state.projects.find((p) => p.id === id) : undefined;
}

export function useProjectHubs(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

const sortProjects = (list: Project[]) => [...list].sort((a, b) => b.createdAt - a.createdAt);

/** Reads every project and its memory. Kept as they were when the read fails, so a hiccup
 *  doesn't empty the sidebar. */
export async function loadProjects(): Promise<void> {
  if (!isTauri) {
    set({ loaded: true });
    return;
  }
  try {
    const { hubs, setAside } = await invoke<{ hubs: string[]; setAside: string[] }>("nyxs_project_hubs_list");
    if (setAside.length) console.warn("[projects] unreadable projects moved aside:", setAside);
    const projects: Project[] = [];
    for (const text of hubs) {
      try {
        const p = normalizeProject(JSON.parse(text));
        if (p) projects.push(p);
      } catch {
        // The backend only lists JSON objects.
      }
    }
    await Promise.all(
      projects.map(async (p) => {
        const text = await invoke<string>("nyxs_project_hub_memory_read", { id: p.id }).catch(() => null);
        if (text !== null) memories.set(p.id, text);
        await ensureProjectHubDir(p.id);
        await refreshProjectFiles(p.id);
        await refreshProjectMemoryFiles(p.id);
      }),
    );
    set({ projects: sortProjects(projects), loaded: true });
  } catch (e) {
    console.warn("[projects] couldn't list the projects:", e);
    set({ loaded: true });
  }
}

const writes = new Map<string, Promise<unknown>>();

/** One write at a time per project, in the order asked: two saves racing on the pool could
 *  leave the older one on disk. */
function queued(id: string, run: () => Promise<void>): Promise<void> {
  const next = (writes.get(id) ?? Promise.resolve()).then(run, run);
  const tail = next.catch(() => undefined);
  writes.set(id, tail);
  void tail.then(() => {
    if (writes.get(id) === tail) writes.delete(id);
  });
  return next;
}

export async function saveProject(p: Project): Promise<void> {
  const others = state.projects.filter((x) => x.id !== p.id);
  set({ projects: sortProjects([...others, p]) });
  if (!isTauri) return;
  await queued(p.id, () => invoke("nyxs_project_hubs_save", { id: p.id, json: JSON.stringify(p, null, 2) }));
}

export async function deleteProject(id: string): Promise<void> {
  set({ projects: state.projects.filter((p) => p.id !== id) });
  memories.delete(id);
  memoryFiles.delete(id);
  if (!isTauri) return;
  await queued(id, () => invoke("nyxs_project_hubs_delete", { id }));
}

export function projectMemory(id: string | undefined | null): string {
  return (id && memories.get(id)) || "";
}

/** The index is refused, not cut, past its limit: whoever wrote it learns and shortens it. */
export class MemoryTooLongError extends Error {
  readonly length: number;
  constructor(length: number) {
    super(`Not saved: MEMORY.md would be ${length} characters, over its limit of ${PROJECT_MEMORY_MAX}. Shorten it: keep the index to what every session needs and move the details into memory files it mentions.`);
    this.length = length;
  }
}

/** Replaces the project's MEMORY.md. Returns the text kept (trimmed); throws a
 *  MemoryTooLongError past PROJECT_MEMORY_MAX. */
export async function writeProjectMemory(id: string, text: string): Promise<string> {
  const kept = text.trim();
  if (kept.length > PROJECT_MEMORY_MAX) throw new MemoryTooLongError(kept.length);
  memories.set(id, kept);
  listeners.forEach((l) => l());
  if (isTauri) await queued(`${id}#memory`, () => invoke("nyxs_project_hub_memory_write", { id, text: kept ? `${kept}\n` : "" }));
  return kept;
}

/** A project's memory file besides MEMORY.md, as the backend lists it. */
export interface ProjectMemoryFile {
  /** As the agent names it: `/notes/deploys.md`. */
  path: string;
  size: number;
  modifiedMs: number;
}

const memoryFiles = new Map<string, ProjectMemoryFile[]>();
/** The files' text outside the app (tests, the browser build), where there is no backend. */
const memoryTexts = new Map<string, string>();
const NO_MEMORY_FILES: ProjectMemoryFile[] = [];
const MEMORY_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export const isMemoryIndex = (path: string) => path.trim().toLowerCase() === MEMORY_INDEX_PATH.toLowerCase();

/** Why a memory file's path is refused, or null: the backend's rules (agent/project_hubs.rs),
 *  checked here too so the dialog and the tools explain it before asking. */
export function memoryPathError(path: string): string | null {
  const bad = `Invalid memory path: ${path}. Use a path like /notes/deploys.md: it starts with /, and each part has only letters, digits, -, _ and . (not first or last).`;
  if (!path.startsWith("/") || path.length > 200) return bad;
  const parts = path.slice(1).split("/");
  if (parts.length > 5) return bad;
  const ok = parts.every((s) => /^[A-Za-z0-9_-]([A-Za-z0-9._-]{0,62}[A-Za-z0-9_-])?$/.test(s) && !MEMORY_RESERVED.test(s.split(".")[0]));
  return ok ? null : bad;
}

const memoryKey = (id: string, path: string) => `${id}\n${path}`;

export function projectMemoryFiles(id: string | undefined | null): ProjectMemoryFile[] {
  return (id && memoryFiles.get(id)) || NO_MEMORY_FILES;
}

export function useProjectMemoryFiles(id: string | undefined | null): ProjectMemoryFile[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => projectMemoryFiles(id),
  );
}

export async function refreshProjectMemoryFiles(id: string): Promise<void> {
  if (!isTauri) return;
  const list = await invoke<ProjectMemoryFile[]>("nyxs_project_hub_memory_files", { id }).catch(() => null);
  if (!list) return;
  memoryFiles.set(id, list);
  listeners.forEach((l) => l());
}

function setLocalMemoryFile(id: string, path: string, text: string | null): void {
  const others = projectMemoryFiles(id).filter((f) => f.path !== path);
  if (text === null) memoryTexts.delete(memoryKey(id, path));
  else memoryTexts.set(memoryKey(id, path), text);
  const next = text === null ? others : [...others, { path, size: new TextEncoder().encode(text).length, modifiedMs: Date.now() }];
  memoryFiles.set(id, next.sort((a, b) => (a.path < b.path ? -1 : 1)));
  listeners.forEach((l) => l());
}

/** A memory file's text; `/MEMORY.md` is the index. Throws when there is none. */
export async function readProjectMemoryFile(id: string, path: string): Promise<string> {
  if (isMemoryIndex(path)) return projectMemory(id);
  const error = memoryPathError(path);
  if (error) throw new Error(error);
  if (!isTauri) {
    const text = memoryTexts.get(memoryKey(id, path));
    if (text === undefined) throw new Error(`No memory file ${path}`);
    return text;
  }
  return invoke<string>("nyxs_project_hub_memory_file_read", { id, path });
}

/** Creates or replaces a memory file; `/MEMORY.md` replaces the index (writeProjectMemory). */
export async function writeProjectMemoryFile(id: string, path: string, text: string): Promise<void> {
  if (isMemoryIndex(path)) {
    await writeProjectMemory(id, text);
    return;
  }
  const error = memoryPathError(path);
  if (error) throw new Error(error);
  if (!isTauri) return setLocalMemoryFile(id, path, text);
  await queued(`${id}#memory`, () => invoke("nyxs_project_hub_memory_file_write", { id, path, text }));
  await refreshProjectMemoryFiles(id);
}

/** Deletes a memory file. False when there was none. The index can't be deleted, only emptied. */
export async function deleteProjectMemoryFile(id: string, path: string): Promise<boolean> {
  if (isMemoryIndex(path)) throw new Error("MEMORY.md is the project's memory index: it can't be deleted. Write it shorter instead.");
  const error = memoryPathError(path);
  if (error) throw new Error(error);
  if (!isTauri) {
    const had = memoryTexts.has(memoryKey(id, path));
    setLocalMemoryFile(id, path, null);
    return had;
  }
  let gone = false;
  await queued(`${id}#memory`, async () => {
    gone = await invoke<boolean>("nyxs_project_hub_memory_file_delete", { id, path });
  });
  await refreshProjectMemoryFiles(id);
  return gone;
}

/** Memories change without the project list changing: this re-renders whoever reads them. */
export function useProjectMemory(id: string | undefined | null): string {
  useProjectHubs();
  // The value itself as the snapshot: the React Compiler would keep a getter's first answer.
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => projectMemory(id),
  );
}

/** A context file of a project (copied into its own folder), with its text when small. */
export interface ProjectFile {
  rel: string;
  size: number;
  text?: string | null;
}

const hubDirs = new Map<string, string>();
const files = new Map<string, ProjectFile[]>();
const NO_FILES: ProjectFile[] = [];

/** The project's own folder in the app's data (its memory and files), made when missing. */
export async function ensureProjectHubDir(id: string): Promise<string | null> {
  const known = hubDirs.get(id);
  if (known || !isTauri) return known ?? null;
  const dir = await invoke<string>("nyxs_project_hub_dir", { id }).catch(() => null);
  if (dir) hubDirs.set(id, dir);
  return dir;
}

export function projectHubDir(id: string | undefined | null): string | null {
  return (id && hubDirs.get(id)) || null;
}

/** The folder of a project's context files, as a path. */
export function projectFilesDir(id: string | undefined | null): string | null {
  const dir = projectHubDir(id);
  return dir ? `${dir}${dir.includes("\\") ? "\\" : "/"}files` : null;
}

/** A project's own data folder: the coordinator of a project with no folder on this computer
 *  works there, and it doesn't belong in the list of the user's folders. */
export function isProjectHubDir(path: string | null | undefined): boolean {
  if (!path) return false;
  const p = path.replace(/[\\/]+$/, "").toLowerCase();
  return [...hubDirs.values()].some((d) => d.replace(/[\\/]+$/, "").toLowerCase() === p);
}

export function projectFiles(id: string | undefined | null): ProjectFile[] {
  return (id && files.get(id)) || NO_FILES;
}

export function useProjectFiles(id: string | undefined | null): ProjectFile[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => projectFiles(id),
  );
}

export async function refreshProjectFiles(id: string): Promise<void> {
  if (!isTauri) return;
  const list = await invoke<ProjectFile[]>("nyxs_project_hub_files", { id }).catch(() => null);
  if (!list) return;
  files.set(id, list);
  listeners.forEach((l) => l());
}

/** Copies files or folders into the project's context. */
export async function addProjectFiles(id: string, paths: string[]): Promise<void> {
  if (!isTauri || !paths.length) return;
  await invoke("nyxs_project_hub_add_files", { id, paths });
  await refreshProjectFiles(id);
}

export async function removeProjectFile(id: string, rel: string): Promise<void> {
  if (!isTauri) return;
  await invoke("nyxs_project_hub_remove_file", { id, rel });
  await refreshProjectFiles(id);
}

export function resetProjectsForTests(
  projects: Project[] = [],
  mem: Record<string, string> = {},
  extra: { dirs?: Record<string, string>; files?: Record<string, ProjectFile[]>; memoryFiles?: Record<string, Record<string, string>> } = {},
): void {
  memories.clear();
  hubDirs.clear();
  files.clear();
  memoryFiles.clear();
  memoryTexts.clear();
  for (const [id, byPath] of Object.entries(extra.memoryFiles ?? {})) for (const [path, text] of Object.entries(byPath)) setLocalMemoryFile(id, path, text);
  for (const [k, v] of Object.entries(extra.dirs ?? {})) hubDirs.set(k, v);
  for (const [k, v] of Object.entries(extra.files ?? {})) files.set(k, v);
  for (const [k, v] of Object.entries(mem)) memories.set(k, v);
  set({ projects: sortProjects(projects), loaded: true });
}
