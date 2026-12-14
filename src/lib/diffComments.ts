import { useSyncExternalStore } from "react";
import type { DiffFile } from "@/components/diff/parse";
import { findLine, type KnownLines } from "@/lib/lineAnchor";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";
import { readWorkspaceLines } from "@/lib/workspaceText";

/** A note on one line of the diff panel, waiting to go to the agent with the others (comment
 *  on lines, then Ctrl+Enter sends them all). */
export interface DiffComment {
  id: string;
  path: string;
  /** Which version the line number is in: "old" for a removed line. */
  side: "old" | "new";
  /** Null once the line was edited or deleted: the comment is then about `code`, wherever it was. */
  line: number | null;
  /** The line as shown, so the agent sees what the comment is about. */
  code: string;
  /** Empty while a new comment hasn't been saved. */
  text: string;
  /** Its text is being written (see `diffDraft`). */
  editing?: boolean;
}

/** Asks the app to open the changes panel, at a file when one is given (detail: its path). */
export const OPEN_DIFF_EVENT = "nyxs:open-diff";
export const openDiff = (path?: string) => window.dispatchEvent(new CustomEvent<string | undefined>(OPEN_DIFF_EVENT, { detail: path }));

const byWorkspace = new Map<string, DiffComment[]>();
const listeners = new Set<() => void>();
const EMPTY: DiffComment[] = [];
const emit = () => listeners.forEach((l) => l());

const set = (workspace: string, list: DiffComment[]) => {
  if (list.length) byWorkspace.set(workspace, list);
  else byWorkspace.delete(workspace);
  emit();
};

export const diffComments = (workspace: string): DiffComment[] => byWorkspace.get(workspace) ?? EMPTY;

/** The comments there are to send: without the new ones still being written. */
const saved = (workspace: string) => diffComments(workspace).filter((c) => c.text);

/** What a comment's line was the last time it was found: the lines of its version of the file. */
const anchors = new Map<string, { lines: KnownLines; at: number }>();

/** The text of a comment being written. Kept here and not in the box, which is drawn again in
 *  another place when a refresh moves its line. */
export interface DiffDraft {
  text: string;
  /** The box had the focus when it was last taken away, with this selection. */
  focused: boolean;
  selection: [number, number];
}
const drafts = new Map<string, DiffDraft>();
export const diffDraft = (id: string): DiffDraft => {
  let d = drafts.get(id);
  if (!d) drafts.set(id, (d = { text: "", focused: true, selection: [0, 0] }));
  return d;
};

const change = (workspace: string, id: string, patch: Partial<DiffComment>) =>
  set(workspace, diffComments(workspace).map((c) => (c.id === id ? { ...c, ...patch } : c)));

/** The lines a diff shows of the version before. */
function oldLines(file: DiffFile): KnownLines {
  const lines: (string | undefined)[] = [];
  for (const h of file.hunks) for (const r of h.rows) if (r.oldLn) lines[r.oldLn - 1] = r.text;
  return Array.from(lines);
}

/** Adds a comment. `file` is the diff it was made on: a removed line is found by it later. */
export function addDiffComment(workspace: string, c: Omit<DiffComment, "id" | "editing">, file?: DiffFile): string {
  const id = Math.random().toString(36).slice(2, 10);
  set(workspace, [...diffComments(workspace), { ...c, id }]);
  if (c.line === null) return id;
  const at = c.line - 1;
  if (c.side === "old") {
    if (file) anchors.set(id, { lines: oldLines(file), at });
    return id;
  }
  void readWorkspaceLines(workspace, c.path).then(
    (lines) => {
      const line = lines?.[at];
      // The file had already changed: its line is all there is to find it by.
      if (c.code && line?.trim() !== c.code.trim()) anchors.set(id, { lines: [c.code], at: 0 });
      else if (lines && line !== undefined) anchors.set(id, { lines, at });
    },
    () => c.code && anchors.set(id, { lines: [c.code], at: 0 }),
  );
  return id;
}

/** Starts a comment on a line, with the box to write it open. */
export function startDiffComment(workspace: string, c: Pick<DiffComment, "path" | "side" | "line" | "code">, file: DiffFile): void {
  // A box left without a word gives way to the new one.
  const left = (o: DiffComment) => !o.text && !diffDraft(o.id).text.trim();
  if (diffComments(workspace).some((o) => !o.text && !left(o) && o.path === c.path && o.side === c.side && o.line === c.line)) return;
  set(workspace, diffComments(workspace).filter((o) => !left(o)));
  editDiffComment(workspace, addDiffComment(workspace, { ...c, text: "" }, file));
}

export function editDiffComment(workspace: string, id: string): void {
  const text = diffComments(workspace).find((c) => c.id === id)?.text ?? "";
  drafts.set(id, { text, focused: true, selection: [text.length, text.length] });
  change(workspace, id, { editing: true });
}

/** Closes the box without keeping what was written: a comment that was never saved goes. */
export function cancelDiffComment(workspace: string, id: string): void {
  drafts.delete(id);
  if (diffComments(workspace).some((c) => c.id === id && !c.text)) removeDiffComment(workspace, id);
  else change(workspace, id, { editing: undefined });
}

export function updateDiffComment(workspace: string, id: string, text: string): void {
  drafts.delete(id);
  change(workspace, id, { text, editing: undefined });
}

export function removeDiffComment(workspace: string, id: string): void {
  anchors.delete(id);
  set(workspace, diffComments(workspace).filter((c) => c.id !== id));
}

/** Where each comment's line is now. `files` are the changes just read; without them only the
 *  lines of the files as they are now are looked for. A comment whose file couldn't be read is
 *  in `unread`. */
async function locate(workspace: string, list: DiffComment[], files?: DiffFile[]): Promise<{ places: Map<string, Partial<DiffComment>>; unread: Set<string> }> {
  const texts = new Map<string, Promise<string[] | null | undefined>>();
  const read = (path: string) => {
    let t = texts.get(path);
    if (!t) texts.set(path, (t = readWorkspaceLines(workspace, path).catch(() => undefined)));
    return t;
  };
  const renamed = (path: string) => files?.find((f) => f.from === path);
  const places = new Map<string, Partial<DiffComment>>();
  const unread = new Set<string>();
  await Promise.all(list.map(async (c) => {
    const anchor = anchors.get(c.id);
    if (!anchor || (c.side === "old" && !files)) return;
    let path = c.path;
    let now: KnownLines | null | undefined;
    let isThere = (_at: number) => true;
    if (c.side === "old") {
      const file = files?.find((f) => f.path === path) ?? renamed(path);
      path = file?.path ?? path;
      now = file ? oldLines(file) : null;
      // Only while it's still removed.
      isThere = (at) => !!file?.hunks.some((h) => h.rows.some((r) => r.type === "del" && r.oldLn === at + 1));
    } else {
      now = await read(path);
      const to = now === null ? renamed(path) : undefined;
      if (to) now = await read((path = to.path));
      if (now === undefined) return void unread.add(c.id);
    }
    const at = now ? findLine(anchor.lines, anchor.at, now) : null;
    if (now && at !== null && isThere(at)) {
      if (anchors.has(c.id)) anchors.set(c.id, { lines: now, at });
      places.set(c.id, { path, line: at + 1 });
    } else {
      // A comment made without its line (a review's finding) says now what it was about.
      places.set(c.id, { path, line: null, code: c.code || anchor.lines[anchor.at] });
    }
  }));
  return { places, unread };
}

const latest = new Map<string, number>();

/** Moves the comments to where their lines are after the changes were read again. */
export async function placeDiffComments(workspace: string, files: DiffFile[]): Promise<void> {
  if (!diffComments(workspace).length) return;
  const turn = (latest.get(workspace) ?? 0) + 1;
  latest.set(workspace, turn);
  const { places } = await locate(workspace, diffComments(workspace), files);
  if (latest.get(workspace) !== turn) return;
  const moved = (c: DiffComment) => {
    const p = places.get(c.id);
    return !!p && (p.line !== c.line || p.path !== c.path);
  };
  if (diffComments(workspace).some(moved)) set(workspace, diffComments(workspace).map((c) => (moved(c) ? { ...c, ...places.get(c.id) } : c)));
}

/** Drops the saved comments; the new ones being written stay. */
export function clearDiffComments(workspace: string): void {
  for (const c of saved(workspace)) anchors.delete(c.id);
  set(workspace, diffComments(workspace).filter((c) => !c.text));
}

export function useDiffComments(workspace: string | null): DiffComment[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (workspace ? diffComments(workspace) : EMPTY),
  );
}

/** How long sending waits for the files: a remote one may take its time, or never answer. */
const SEND_WAIT_MS = 1500;

/** Sends every comment on the workspace's diff to the agent as one message, and clears them.
 *  It goes like a message the user typed (queued while the agent works). Their lines are looked
 *  for first, since the agent may have changed the files after the view read them, and a comment
 *  whose line couldn't be checked goes without its number. */
export function sendDiffReview(workspace: string, labels: { intro: string; removedLine: string }): boolean {
  const list = saved(workspace);
  if (!list.length) return false;
  const toCheck = new Set(list.filter((c) => c.side === "new" && anchors.has(c.id)).map((c) => c.id));
  const given = new Promise<null>((done) => setTimeout(() => done(null), SEND_WAIT_MS));
  const located = Promise.race([locate(workspace, list), given]);
  clearDiffComments(workspace);
  void located.then((found) => {
    const placed = list.map((c) => {
      const checked = !toCheck.has(c.id) || (!!found && !found.unread.has(c.id));
      return checked ? { ...c, ...found?.places.get(c.id) } : { ...c, line: null };
    });
    window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: formatDiffReview(placed, labels) }));
  });
  return true;
}

/** The comments as one message for the agent: each with its file and line (clickable in the
 *  chat), the line it's about, and what the user wrote. In file order, then line order. */
export function formatDiffReview(comments: DiffComment[], labels: { intro: string; removedLine: string }): string {
  const sorted = [...comments].sort((a, b) => a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0));
  const parts = sorted.map((c) => {
    const where = `\`${c.path}${c.line === null ? "" : `:${c.line}`}\`${c.side === "old" ? ` ${labels.removedLine}` : ""}`;
    const code = c.code.trim() ? `\n> ${c.code.trim()}` : "";
    return `${where}${code}\n${c.text.trim()}`;
  });
  return `${labels.intro}\n\n${parts.join("\n\n")}`;
}
