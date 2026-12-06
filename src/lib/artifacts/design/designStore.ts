import { useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { artifactById, readArtifactPage, updateArtifactPage } from "../artifactStore";
import { BLANK_BOARD_HTML, defaultDesign, MAIN_BOARD_ID, normalizeDesign, type DesignDoc, type Launch } from "./model";

// The open artifact's design document, with its undo history, one per
// artifact: every edit (a moved note, a restyled element) is one step back with Ctrl+Z. The
// document is saved a moment after the last change; an artboard's page is saved as it changes
// (the artifact's own page as a new version).

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const SAVE_MS = 400;
const MAX_STEPS = 100;

/** One undoable step: the document as it was, or an artboard's page as it was. */
type Single = { doc: DesignDoc } | { board: string; html: string };
/** One step, or several made by one operation on several artboards (undone together). */
type Step = Single | { group: Single[] };

interface State {
  artifactId: string | null;
  doc: DesignDoc | null;
  canUndo: boolean;
  canRedo: boolean;
  /** The design file couldn't be read or is damaged: nothing is shown or saved over it. */
  loadError: boolean;
  /** Saving changes, all saved, or the last save failed (the save status). */
  save: "saved" | "saving" | "error";
}

let state: State = { artifactId: null, doc: null, canUndo: false, canRedo: false, loadError: false, save: "saved" };
/** Saves under way, and what failed last (to try again). */
let inflight = 0;
let failedBoard: { board: string; html: string } | null = null;

/** Runs a save and keeps the status: saving while any runs, an error until one succeeds again. */
async function tracked(run: () => Promise<unknown>, onFail?: () => void): Promise<boolean> {
  inflight++;
  set({ save: "saving" });
  try {
    await run();
    inflight--;
    if (!inflight && state.save !== "error") set({ save: "saved" });
    return true;
  } catch (e) {
    inflight--;
    console.warn("[design] couldn't save:", e);
    onFail?.();
    set({ save: "error" });
    return false;
  }
}

/** Saves again what couldn't be saved (the status's Retry). */
export async function retrySave(): Promise<void> {
  set({ save: "saving" });
  const board = failedBoard;
  failedBoard = null;
  if (board) await writeBoard(board.board, board.html);
  flushSave();
  if (!inflight && state.save === "saving") set({ save: "saved" });
}
let undo: Step[] = [];
let redo: Step[] = [];
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** The pages of the artboards as the editor last saw them, for the undo of a page edit. */
const pages = new Map<string, string>();
/** Tells the open artboards to load their page again (after an undo of a page edit). */
const reloadListeners = new Set<(board: string) => void>();
/** Local designs and boards outside the app (tests). */
const localDesigns = new Map<string, string>();
const localBoards = new Map<string, string>();

function set(next: Partial<State>): void {
  state = { ...state, ...next, canUndo: undo.length > 0, canRedo: redo.length > 0 };
  listeners.forEach((l) => l());
}

export function useDesign(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const designSnapshot = () => state;

/** Loads an artboard's page again in the open editor (its file changed outside it). */
export function reloadBoard(board: string): void {
  reloadListeners.forEach((l) => l(board));
}

export function onBoardReload(fn: (board: string) => void): () => void {
  reloadListeners.add(fn);
  return () => reloadListeners.delete(fn);
}

function parseDesign(text: string): DesignDoc | null {
  try {
    return text ? normalizeDesign(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

/** Opens an artifact's design, made the first time from its own page. */
export async function openDesign(artifactId: string): Promise<void> {
  if (state.artifactId === artifactId && state.doc) return;
  flushSave();
  undo = [];
  redo = [];
  pages.clear();
  set({ artifactId, doc: null, loadError: false });
  const a = artifactById(artifactId);
  let text: string;
  try {
    text = isTauri ? await invoke<string>("nyxs_artifact_design_read", { id: artifactId }) : (localDesigns.get(artifactId) ?? "");
  } catch {
    if (state.artifactId === artifactId) set({ loadError: true });
    return;
  }
  let doc = parseDesign(text);
  if (state.artifactId !== artifactId) return;
  // A file that is there but doesn't read as a design is never replaced by a blank one (the next
  // save would overwrite it): the editor says "Couldn't load this canvas".
  if (!doc && text.trim()) {
    set({ loadError: true });
    return;
  }
  if (!doc) {
    // A design made from its tile starts as an empty canvas: its page is the
    // placeholder until Nyxs writes the first artboard.
    const page = await readArtifactPage(artifactId).catch(() => "");
    doc = defaultDesign(a?.name ?? "Untitled");
    if (!page || /data-nyxs-blank=/.test(page)) doc = { ...doc, pages: doc.pages.map((p) => ({ ...p, items: [] })) };
  }
  if (state.artifactId !== artifactId) return;
  ownMain = a?.version ?? 0;
  set({ doc });
}

/** The artifact's version this editor last wrote, so its own saves don't reload the artboard. */
let ownMain = 0;
/** Saves of the main page under way: the store announces their version before they return. */
let mainWrites = 0;
/** Whether the artifact's version `v` is one this editor wrote (or is writing now). */
export const ownsMainVersion = (v: number) => mainWrites > 0 || v <= ownMain;

/** Replaces the document without an undo step (an artboard growing with its content). */
export function replaceDesign(change: (doc: DesignDoc) => DesignDoc): void {
  const doc = state.doc;
  if (!doc) return;
  const next = change(doc);
  if (next === doc) return;
  set({ doc: next });
  scheduleSave();
}

/** Tries to open the design again (its file couldn't be read). */
export async function retryOpenDesign(artifactId: string): Promise<void> {
  set({ artifactId: null, doc: null, loadError: false });
  await openDesign(artifactId);
}

export function closeDesign(): void {
  flushSave();
  undo = [];
  redo = [];
  pages.clear();
  set({ artifactId: null, doc: null });
}

// Where the editor is (a page, or an artboard on its own), written into the design with its next
// save: looking around alone doesn't make a new version.
let launch: Launch | undefined;

/** Notes where the design should open next time. */
export function noteLaunch(l: Launch): void {
  launch = l;
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_MS);
  if (state.save !== "error") set({ save: "saving" });
}

function flushSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const { artifactId } = state;
  let { doc } = state;
  if (!artifactId || !doc) return;
  if (launch && JSON.stringify(launch) !== JSON.stringify(doc.launch)) {
    doc = { ...doc, launch };
    set({ doc });
  }
  const json = JSON.stringify(doc);
  if (!isTauri) {
    localDesigns.set(artifactId, json);
    if (!inflight && state.save === "saving") set({ save: "saved" });
    return;
  }
  void tracked(() => invoke("nyxs_artifact_design_write", { id: artifactId, json }));
}

// Steps of an operation on several artboards, gathered while it runs.
let gathering: Single[] | null = null;

// The editor's saves of artboards still waiting (they wait a moment for more changes).
let flushBoards: (() => Promise<void>) | null = null;

/** The editor gives the way to save its artboards' pending changes now. */
export function onFlushBoards(fn: () => Promise<void>): () => void {
  flushBoards = fn;
  return () => {
    if (flushBoards === fn) flushBoards = null;
  };
}

/** Runs an operation that changes several artboards as one undo step. */
export async function asOneStep(run: () => Promise<void>): Promise<void> {
  if (gathering) return run();
  gathering = [];
  try {
    await run();
    await flushBoards?.();
  } finally {
    const steps = gathering;
    gathering = null;
    if (steps.length === 1) push(steps[0]);
    else if (steps.length > 1) push({ group: steps });
  }
}

function push(step: Step): void {
  if (gathering && !("group" in step)) {
    gathering.push(step);
    redo = [];
    return;
  }
  undo.push(step);
  if (undo.length > MAX_STEPS) undo.shift();
  redo = [];
}

/** Changes the document as one undo step (or as part of the last one, with `merge`, for a
 *  drag that changes it many times). */
export function editDesign(change: (doc: DesignDoc) => DesignDoc, opts: { merge?: boolean } = {}): void {
  const doc = state.doc;
  if (!doc) return;
  const next = change(doc);
  if (next === doc) return;
  if (!opts.merge) push({ doc });
  lastBoardStep = null;
  set({ doc: next });
  scheduleSave();
}

/** Drops the step a gesture opened and puts the document back as it was (Esc during a drag),
 *  with nothing left to redo. */
export function cancelStep(): void {
  const step = undo[undo.length - 1];
  if (!step || !("doc" in step)) return;
  undo.pop();
  lastBoardStep = null;
  set({ doc: step.doc });
  scheduleSave();
}

/** Starts a step that later merged edits belong to (a drag's first frame). */
export function beginStep(): void {
  if (state.doc) push({ doc: state.doc });
  set({});
}

async function readBoard(board: string): Promise<string> {
  const id = state.artifactId;
  if (!id) return "";
  if (board === MAIN_BOARD_ID) return readArtifactPage(id);
  if (!isTauri) return localBoards.get(`${id}/${board}`) ?? "";
  return invoke<string>("nyxs_artifact_board_read", { id, board });
}

async function writeBoard(board: string, html: string): Promise<void> {
  const id = state.artifactId;
  if (!id) return;
  pages.set(board, html);
  if (board === MAIN_BOARD_ID) {
    mainWrites++;
    try {
      await tracked(
        async () => {
          const a = await updateArtifactPage(id, html);
          ownMain = Math.max(ownMain, a.version);
        },
        () => (failedBoard = { board, html }),
      );
    } finally {
      mainWrites--;
    }
    return;
  }
  if (!isTauri) {
    localBoards.set(`${id}/${board}`, html);
    return;
  }
  await tracked(() => invoke("nyxs_artifact_board_write", { id, board, html }), () => (failedBoard = { board, html }));
}

/** Remembers an artboard's page as loaded, so its first edit can be undone. */
export function knowBoardPage(board: string, html: string): void {
  if (!pages.has(board)) pages.set(board, html);
}

/** Edits of the same gesture on the same artboard this close together are one undo step
 *  (1200 ms, keyed by the gesture: nudges, a resize, one style). */
const MERGE_MS = 1200;
let lastBoardStep: { board: string; key: string; at: number } | null = null;

/** Saves an artboard's page edited in the editor, as one undo step. `key` names the gesture
 *  that changed it; without one an edit never merges with the one before. */
export async function saveBoardPage(board: string, html: string, key = ""): Promise<void> {
  const before = pages.get(board) ?? (await readBoard(board).catch(() => ""));
  if (before === html) return;
  const now = Date.now();
  const last = undo[undo.length - 1];
  const merge = !!key && lastBoardStep?.board === board && lastBoardStep.key === key && now - lastBoardStep.at < MERGE_MS && !!last && "board" in last && last.board === board;
  if (!merge) push({ board, html: before });
  else redo = [];
  lastBoardStep = { board, key, at: now };
  set({});
  await writeBoard(board, html);
}

/** An artboard's page as saved (for exports and copies). */
export async function boardPage(board: string): Promise<string> {
  return pages.get(board) ?? readBoard(board);
}

/** Copies an artboard's page to a new one (a duplicated or pasted artboard). */
export async function copyBoardPage(from: string, to: string): Promise<void> {
  const html = await boardPage(from).catch(() => "");
  await createBoardPage(to, html || BLANK_BOARD_HTML);
}

/** Makes a blank artboard's page (a new artboard). */
export async function createBoardPage(board: string, html: string): Promise<void> {
  const id = state.artifactId;
  if (!id) return;
  pages.set(board, html);
  if (!isTauri) localBoards.set(`${id}/${board}`, html);
  else await invoke("nyxs_artifact_board_write", { id, board, html });
}

async function apply(step: Step, into: Step[]): Promise<void> {
  if ("group" in step) {
    // Undone last first; what comes back is one group again.
    const back: Step[] = [];
    for (const s of [...step.group].reverse()) await apply(s, back);
    into.push({ group: (back as Single[]).reverse() });
    return;
  }
  if ("doc" in step) {
    if (state.doc) into.push({ doc: state.doc });
    set({ doc: step.doc });
    scheduleSave();
    return;
  }
  const current = pages.get(step.board) ?? (await readBoard(step.board).catch(() => ""));
  into.push({ board: step.board, html: current });
  set({});
  await writeBoard(step.board, step.html);
  reloadListeners.forEach((l) => l(step.board));
}

/** The one page the next undo (or redo) changes, or null when it changes none or several
 *  (pages added, removed or reordered count as the canvas). */
export function stepPage(dir: "undo" | "redo"): string | null {
  const step = (dir === "undo" ? undo : redo).at(-1);
  const doc = state.doc;
  if (!step || !doc || "group" in step) return null;
  if ("board" in step) return doc.pages.find((p) => p.items.some((i) => i.id === step.board))?.id ?? null;
  const other = step.doc;
  if (other.pages.map((p) => p.id).join() !== doc.pages.map((p) => p.id).join()) return null;
  const changed = doc.pages.filter((p, n) => JSON.stringify(p) !== JSON.stringify(other.pages[n]));
  return changed.length === 1 ? changed[0].id : null;
}

/** Undoes the last step; false when there was none (the editor says so). */
export async function undoDesign(): Promise<boolean> {
  lastBoardStep = null;
  const step = undo.pop();
  if (!step) return false;
  await apply(step, redo);
  return true;
}

export async function redoDesign(): Promise<boolean> {
  const step = redo.pop();
  if (!step) return false;
  await apply(step, undo);
  return true;
}

/** The page of an artboard on the preview protocol, with the editor's engine: the artifact's
 *  current page, or one of its boards. `nonce` loads it again. */
export function boardSrc(origin: string, artifactId: string, board: string, nonce = 0, engine = true): string {
  const base = `${origin}/__nyxs/artifact/${encodeURIComponent(artifactId)}`;
  const path = board === MAIN_BOARD_ID ? "" : `/b/${encodeURIComponent(board)}`;
  return `${base}${path}${engine ? "/edit" : ""}${nonce ? `?r=${nonce}` : ""}`;
}

export function resetDesignForTests(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  undo = [];
  redo = [];
  lastBoardStep = null;
  launch = undefined;
  ownMain = 0;
  pages.clear();
  localDesigns.clear();
  localBoards.clear();
  state = { artifactId: null, doc: null, canUndo: false, canRedo: false, loadError: false, save: "saved" };
  inflight = 0;
  failedBoard = null;
}

/** A design file as it is outside the app (tests). */
export const localDesignForTests = (artifactId: string, json?: string): string | undefined => {
  if (json !== undefined) localDesigns.set(artifactId, json);
  return localDesigns.get(artifactId);
};
