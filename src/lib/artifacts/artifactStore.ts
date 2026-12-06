import { useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { PREVIEW_ORIGIN } from "@/lib/previewWebview";
import { ARTIFACT_NAME_MAX, isArtifactType, type Artifact, type ArtifactFolder, type ArtifactType } from "./types";
import { parseArtifactLink } from "./artifactLinks";

// The user's artifacts, kept by the backend in the app's data folder (agent/artifacts.rs). One
// store for the whole app: the Artifacts page, the sidebar's pins, the side panel and the
// agent's tools (artifactTools.ts) all read it.

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface State {
  artifacts: Artifact[];
  folders: ArtifactFolder[];
  loaded: boolean;
}

let state: State = { artifacts: [], folders: [], loaded: false };
const listeners = new Set<() => void>();
/** The pages outside the app (tests, the browser build), where there is no backend. */
const localPages = new Map<string, string[]>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** A saved artifact as the app uses it, whatever an older or hand-edited file holds; null when
 *  it isn't one. */
export function normalizeArtifact(raw: unknown, thumb = false): Artifact | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id).trim();
  if (!id) return null;
  const createdAt = num(r.createdAt);
  const updatedAt = num(r.updatedAt) || createdAt;
  return {
    id,
    name: str(r.name).trim().slice(0, ARTIFACT_NAME_MAX) || id,
    type: isArtifactType(r.type) ? r.type : "other",
    createdAt,
    updatedAt,
    openedAt: num(r.openedAt) || updatedAt,
    version: Math.max(1, num(r.version)),
    ...(str(r.description).trim() ? { description: str(r.description).trim() } : {}),
    ...(r.pinned === true ? { pinned: true } : {}),
    ...(str(r.folderId) ? { folderId: str(r.folderId) } : {}),
    ...(str(r.projectId) ? { projectId: str(r.projectId) } : {}),
    ...(str(r.sessionId) ? { sessionId: str(r.sessionId) } : {}),
    ...(str(r.workspace) ? { workspace: str(r.workspace) } : {}),
    ...(thumb ? { thumb: true, thumbAt: num(r.thumbAt) || updatedAt } : {}),
  };
}

export function newArtifactId(): string {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const newFolderId = () => `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function artifactsSnapshot(): Artifact[] {
  return state.artifacts;
}

export function artifactById(id: string | undefined | null): Artifact | undefined {
  return id ? state.artifacts.find((a) => a.id === id) : undefined;
}

export function useArtifacts(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Reads every artifact and folder. Kept as they were when the read fails. */
export async function loadArtifacts(): Promise<void> {
  if (!isTauri) {
    set({ loaded: true });
    return;
  }
  try {
    const [entries, foldersText] = await Promise.all([
      invoke<{ meta: string; thumb: boolean }[]>("nyxs_artifacts_list"),
      invoke<string>("nyxs_artifact_folders_read").catch(() => "[]"),
    ]);
    const artifacts: Artifact[] = [];
    for (const e of entries) {
      try {
        const a = normalizeArtifact(JSON.parse(e.meta), e.thumb);
        if (a) artifacts.push(a);
      } catch {
        // The backend only lists JSON objects.
      }
    }
    set({ artifacts, folders: parseFolders(foldersText), loaded: true });
  } catch (e) {
    console.warn("[artifacts] couldn't list the artifacts:", e);
    set({ loaded: true });
  }
}

let loading: Promise<void> | null = null;

/** Loads the artifacts once, the first time something needs them. */
export function ensureArtifactsLoaded(): Promise<void> {
  if (state.loaded) return Promise.resolve();
  loading ??= loadArtifacts().finally(() => {
    loading = null;
  });
  return loading;
}

function parseFolders(text: string): ArtifactFolder[] {
  try {
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
      .filter((f) => str(f.id) && str(f.name).trim())
      .map((f) => ({ id: str(f.id), name: str(f.name).trim(), createdAt: num(f.createdAt) }));
  } catch {
    return [];
  }
}

const writes = new Map<string, Promise<unknown>>();

/** One write at a time per artifact, in the order asked. */
function queued<T>(id: string, run: () => Promise<T>): Promise<T> {
  const next = (writes.get(id) ?? Promise.resolve()).then(run, run);
  const tail = next.catch(() => undefined);
  writes.set(id, tail);
  void tail.then(() => {
    if (writes.get(id) === tail) writes.delete(id);
  });
  return next;
}

/** What goes to disk: the list's own fields stay out. */
function stored(a: Artifact): string {
  const { thumb: _thumb, ...rest } = a;
  return JSON.stringify(rest, null, 2);
}

function put(a: Artifact): void {
  set({ artifacts: [...state.artifacts.filter((x) => x.id !== a.id), a] });
}

/** Saves an artifact's details (name, pin, folder, project…). */
export async function saveArtifact(a: Artifact): Promise<void> {
  put(a);
  if (!isTauri) return;
  await queued(a.id, () => invoke("nyxs_artifact_save_meta", { id: a.id, json: stored(a) }));
}

async function writePage(id: string, html: string): Promise<number> {
  if (!isTauri) {
    const pages = localPages.get(id) ?? [];
    pages.push(html);
    localPages.set(id, pages);
    return pages.length;
  }
  return queued(`${id}#page`, () => invoke<number>("nyxs_artifact_write", { id, html }));
}

export interface NewArtifact {
  name: string;
  type: ArtifactType;
  html: string;
  description?: string;
  sessionId?: string;
  workspace?: string | null;
  projectId?: string;
}

export async function createArtifact(input: NewArtifact): Promise<Artifact> {
  const id = newArtifactId();
  const now = Date.now();
  const version = await writePage(id, input.html);
  const a: Artifact = {
    id,
    name: input.name.trim().slice(0, ARTIFACT_NAME_MAX) || "Untitled",
    type: input.type,
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    version,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.workspace ? { workspace: input.workspace } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
  };
  await saveArtifact(a);
  return a;
}

/** Writes a new version of the artifact's page. */
export async function updateArtifactPage(id: string, html: string, from: { sessionId?: string; workspace?: string | null } = {}): Promise<Artifact> {
  const a = artifactById(id);
  if (!a) throw new Error(`No artifact ${id}.`);
  const version = await writePage(id, html);
  const now = Date.now();
  const next: Artifact = {
    ...a,
    version,
    updatedAt: now,
    openedAt: now,
    ...(from.sessionId ? { sessionId: from.sessionId, workspace: from.workspace ?? a.workspace } : {}),
  };
  await saveArtifact(next);
  return next;
}

export async function readArtifactPage(id: string, version?: number): Promise<string> {
  if (!isTauri) {
    const pages = localPages.get(id);
    const html = pages?.[(version ?? pages.length) - 1];
    if (html === undefined) throw new Error(`No artifact ${id}.`);
    return html;
  }
  return invoke<string>("nyxs_artifact_read", { id, version: version ?? null });
}

export interface ArtifactVersion {
  version: number;
  at: number;
}

export async function artifactVersions(id: string): Promise<ArtifactVersion[]> {
  if (!isTauri) return (localPages.get(id) ?? []).map((_, i) => ({ version: i + 1, at: 0 }));
  return invoke<ArtifactVersion[]>("nyxs_artifact_versions", { id });
}

/** Makes an older version the current one, as a new version (the history stays whole). */
export async function restoreArtifactVersion(id: string, version: number): Promise<Artifact> {
  const html = await readArtifactPage(id, version);
  return updateArtifactPage(id, html);
}

export async function deleteArtifact(id: string): Promise<void> {
  set({ artifacts: state.artifacts.filter((a) => a.id !== id) });
  localPages.delete(id);
  if (!isTauri) return;
  await queued(id, () => invoke("nyxs_artifact_delete", { id }));
}

/** A copy next to it, named `name`, with its current page as its first version. */
export async function duplicateArtifact(id: string, name: string): Promise<Artifact> {
  const a = artifactById(id);
  if (!a) throw new Error(`No artifact ${id}.`);
  const copyId = newArtifactId();
  let version = 1;
  if (isTauri) version = await invoke<number>("nyxs_artifact_duplicate", { from: id, to: copyId });
  else localPages.set(copyId, [await readArtifactPage(id)]);
  const now = Date.now();
  // The backend copied the thumbnail too; the pin stays with the original.
  const { pinned: _pinned, ...rest } = a;
  const copy: Artifact = { ...rest, id: copyId, name: name.slice(0, ARTIFACT_NAME_MAX), createdAt: now, updatedAt: now, openedAt: now, version };
  await saveArtifact(copy);
  return copy;
}

export async function markArtifactOpened(id: string): Promise<void> {
  const a = artifactById(id);
  if (a) await saveArtifact({ ...a, openedAt: Date.now() });
}

/** Keeps a picture of the artifact (base64 PNG) for its card. */
export async function saveArtifactThumb(id: string, png: string): Promise<void> {
  if (!isTauri) return;
  await invoke("nyxs_artifact_save_thumb", { id, png });
  const a = artifactById(id);
  if (a) put({ ...a, thumb: true, thumbAt: Date.now() });
}

export async function exportArtifact(id: string, path: string): Promise<void> {
  if (!isTauri) return;
  await invoke("nyxs_artifact_export", { id, path });
}

async function saveFolders(folders: ArtifactFolder[]): Promise<void> {
  set({ folders });
  if (!isTauri) return;
  await queued("#folders", () => invoke("nyxs_artifact_folders_write", { json: JSON.stringify(folders, null, 2) }));
}

export async function createArtifactFolder(name: string): Promise<ArtifactFolder> {
  const folder: ArtifactFolder = { id: newFolderId(), name: name.trim().slice(0, ARTIFACT_NAME_MAX), createdAt: Date.now() };
  await saveFolders([...state.folders, folder]);
  return folder;
}

export async function renameArtifactFolder(id: string, name: string): Promise<void> {
  await saveFolders(state.folders.map((f) => (f.id === id ? { ...f, name: name.trim().slice(0, ARTIFACT_NAME_MAX) } : f)));
}

/** Deletes a folder; its artifacts stay, out of any folder. */
export async function deleteArtifactFolder(id: string): Promise<void> {
  await saveFolders(state.folders.filter((f) => f.id !== id));
  await Promise.all(state.artifacts.filter((a) => a.folderId === id).map((a) => {
    const { folderId: _f, ...rest } = a;
    return saveArtifact(rest);
  }));
}

/** The page of an artifact's version on the preview protocol (`agent/artifacts.rs`). Each
 *  version has its own address, so a new one reloads the frame and an old one is never stale. */
export function artifactSrc(a: Pick<Artifact, "id" | "version">, version = a.version): string {
  return `${PREVIEW_ORIGIN}/__nyxs/artifact/${encodeURIComponent(a.id)}/v/${version}`;
}

export function artifactThumbSrc(a: Pick<Artifact, "id" | "thumbAt">): string {
  return `${PREVIEW_ORIGIN}/__nyxs/artifact/${encodeURIComponent(a.id)}/thumb.png?t=${a.thumbAt ?? 0}`;
}

/** "Copiar enlace": the address that opens the artifact in Nyxs. */
export const artifactLink = (id: string) => `nyxs://artifact/${id}`;

/** The artifact a `nyxs://artifact/<id>` link names (also one to a page or artboard of it). */
export function artifactIdFromLink(url: string): string | null {
  return parseArtifactLink(url)?.id ?? null;
}

export function resetArtifactsForTests(artifacts: Artifact[] = [], folders: ArtifactFolder[] = [], pages: Record<string, string[]> = {}): void {
  localPages.clear();
  for (const [id, list] of Object.entries(pages)) localPages.set(id, [...list]);
  set({ artifacts, folders, loaded: true });
}
