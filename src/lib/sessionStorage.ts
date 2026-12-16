import { invoke } from "@/lib/ipc";
import { generateUniqueWordSlug } from "@/lib/words";
import { descendantsOf } from "@/lib/sessionTree";
import type { SessionPrLink } from "@/lib/sessionPrLinks";
import { fileHistoryJson, type Chat } from "@/lib/chatStore";
import { withoutRepeated } from "@/lib/chatMessages";
import { refreshRoom } from "@/lib/room/roomStore";
import { showFileNotice } from "@/lib/fileNotices";
import { withoutOldToolImages } from "@/lib/toolImageHistory";
import { messageLine } from "@/lib/messageLine";
import type { ChatMessage } from "@/components/Message";
import type { ProjectSessionFields } from "@/lib/projects/types";
import { projectFieldsOf } from "@/lib/projects/sessionFields";
import { latestTotals, readTotals, type TokenTotals } from "@/lib/projects/projectUsage";
import { conversationSig, mergeSessionCopies, sharedStart } from "@/lib/sessionMerge";
import {
  mergeReadSession,
  mergeUnapplied,
  sameStamp,
  sessionMerges,
  setReadStamp,
  setSyncedTranscript,
  syncedTranscript,
  wasReplaced,
  type SyncedTranscript,
  type TranscriptStamp,
} from "@/lib/sessionSync";
import { savedWrapUp, wrapUpStatusOf, type WrapUpStatus } from "@/lib/turnWrapUp";
import {
  deserializeFileHistory,
  fileHistoryCanRestore,
  fileHistoryRewind,
  type SerializedFileHistory,
  type UpdateFileHistory,
} from "@/lib/fileHistory";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface SessionMeta extends ProjectSessionFields {
  title: string;
  contextTokens?: number;
  plan?: string;
  summary?: string;
  compactedUpTo?: number;
  compactions?: Chat["compactions"];
  fileHistory?: Chat["fileHistory"];
  model?: string;
  permissionMode?: Chat["permissionMode"];
  worktree?: Chat["worktree"];
  worktreePending?: Chat["worktreePending"];
  environmentId?: string;
  parentId?: string;
  effort?: Chat["effort"];
  goal?: Chat["goal"];
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
  archivedAt?: number;
  /** The PRs the session opened, read by their URL (see sessionPrLinks). */
  prs?: SessionPrLink[];
  /** Before `prs`: the branch the session pushed, which `gh pr list --head` finds its PR by. Still
   *  read as a link by branch; new links never write it. A PR number or URL here is a link from
   *  0.8.28 to a merged PR and is ignored (see isMergedPrLink). */
  prBranch?: string;
  /** The session itself pushed `prBranch` (or opened its PR). Older sessions recorded the
   *  branch they merely ran on, so without this their PR link has to be double-checked. */
  prPushed?: boolean;
  /** Where the session stands, from its last turn's wrap-up (turnWrapUp.ts), so the sidebar of
   *  another computer, or of a remote folder's, shows it too. */
  wrapUp?: WrapUpStatus;
  /** Its tokens so far (Chat.usageTotals), for a project's Usage without reading the transcript. */
  usageTotals?: TokenTotals;
}

export interface SessionSummary extends ProjectSessionFields {
  id: string;
  title: string;
  createdAt: number;
  modifiedAt: number;
  messageCount: number;
  gitBranch?: string;
  workspace?: string;
  archived?: boolean;
  archivedAt?: number;
  prs?: SessionPrLink[];
  prBranch?: string;
  prPushed?: boolean;
  worktree?: Chat["worktree"];
  /** The session that started this one (see Chat.parentId). */
  parentId?: string;
  wrapUp?: WrapUpStatus;
  usageTotals?: TokenTotals;
}

/** Sessions deleted while the app runs. A save already on its way when the delete ran (the
 *  autosave timer, the last save of a stopped turn, a title arriving late) must not write the
 *  files back, and a listing read before the delete must not show the row again. */
const deletedSessions = new Set<string>();

export function isDeletedSession(sessionId: string): boolean {
  return deletedSessions.has(sessionId);
}

export function newSessionId(existing: Iterable<string> = []): string {
  return generateUniqueWordSlug(new Set([...existing, ...deletedSessions]));
}

export async function appendMessage(
  workspace: string | null,
  sessionId: string,
  message: ChatMessage,
): Promise<void> {
  if (!isTauri || !workspace || deletedSessions.has(sessionId)) return;
  await invoke("nyxs_session_append", {
    workspace,
    sessionId,
    line: messageLine(message),
  });
}

/** How many times a meta's edit starts over because another window wrote it meanwhile. */
const META_TRIES = 5;

/** Reads a session's meta, makes the change and writes it back. The backend writes it only over
 *  the version read here, so a change another window made in between is never undone: this one is
 *  made again on top. `change` gets null for a session without a meta, and answers null to write
 *  nothing. One that couldn't be read is left alone: a fresh meta would drop its archived state, PR
 *  links and creation date. The meta comes without its file history, which stays as it is unless
 *  `change` answers with a `fileHistory` key (see saveMeta). */
async function editSessionMeta(
  workspace: string,
  sessionId: string,
  change: (meta: SessionMeta | null) => SessionMeta | null,
): Promise<void> {
  for (let i = 0; i < META_TRIES; i++) {
    if (!isTauri || deletedSessions.has(sessionId)) return;
    const read = await readSessionMetaChecked(workspace, sessionId, true);
    if (read.status === "unreadable") {
      console.warn(`[sessions] meta of ${sessionId} couldn't be read, not saving over it: ${read.error}`);
      return;
    }
    const next = change(read.status === "ok" ? read.meta : null);
    if (!next) return;
    // A backend without versions (an older one, a test's) gets the whole meta and the text it replaces.
    const written =
      read.version === undefined
        ? await invoke<boolean>("nyxs_session_write_meta", {
            workspace,
            sessionId,
            json: JSON.stringify(next, null, 2),
            expected: read.raw,
          })
        : await saveMeta(workspace, sessionId, next, read.version);
    if (written !== false) return;
  }
  throw new Error(`The meta of ${sessionId} keeps changing elsewhere`);
}

/** The file history in each session's meta as this window last read or wrote it, with the meta's
 *  version then. */
const metaHistories = new Map<string, { version: string; fileHistory: SerializedFileHistory | undefined }>();

const sameStrings = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether two file histories are the same one. A snapshot is never changed once made (a change
 *  makes a new array), so the same array of snapshots, files and sequence is the same history. */
function sameFileHistory(a: SerializedFileHistory | undefined, b: SerializedFileHistory | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.snapshots === b.snapshots && a.snapshotSequence === b.snapshotSequence && sameStrings(a.trackedFiles, b.trackedFiles);
}

/** Writes the meta over `version`, sending its file history only when the file may not hold it
 *  already: a save during a reply sent the whole history (375 KB in a long session) every second.
 *  An edit made on the meta as read (no `fileHistory` key) leaves the one on disk as it is. */
async function saveMeta(workspace: string, sessionId: string, next: SessionMeta, version: string): Promise<boolean> {
  const known = metaHistories.get(sessionId);
  const onDisk = known?.version === version ? known : undefined;
  const { fileHistory, ...rest } = next;
  const keep = !("fileHistory" in next) || (!!onDisk && sameFileHistory(onDisk.fileHistory, fileHistory));
  let json = JSON.stringify(rest, null, 2);
  if (!keep && fileHistory !== undefined) {
    const member = `"fileHistory": ${fileHistoryJson(fileHistory)}`;
    json = json === "{}" ? `{\n  ${member}\n}` : `${json.slice(0, -2)},\n  ${member}\n}`;
  }
  const saved = await invoke<{ written: boolean; version: string | null }>("nyxs_session_save_meta", {
    workspace,
    sessionId,
    json,
    version,
    keepFileHistory: keep,
  });
  if (!saved.written) return false;
  const now = !keep ? { fileHistory } : onDisk;
  if (saved.version !== null && now) metaHistories.set(sessionId, { version: saved.version, fileHistory: now.fileHistory });
  else metaHistories.delete(sessionId);
  return true;
}

const metaLocks = new Map<string, Promise<unknown>>();

/** Read-modify-writes of one session's meta run one at a time: a chat save that read the meta
 *  just before a PR link was written would otherwise write the old meta back and drop the link. */
function withMetaLock<T>(workspace: string, sessionId: string, fn: () => Promise<T>): Promise<T> {
  const key = `${workspace}\n${sessionId}`;
  const next = (metaLocks.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => undefined);
  metaLocks.set(key, tail);
  void tail.then(() => {
    if (metaLocks.get(key) === tail) metaLocks.delete(key);
  });
  return next;
}

/** Resolves once the session writes asked for so far have ended. */
export async function sessionWritesDone(): Promise<void> {
  await Promise.all(metaLocks.values());
}

export async function renameSession(
  workspace: string | null,
  sessionId: string,
  title: string,
): Promise<void> {
  if (!workspace) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) => meta && { ...meta, title: title.trim() });
  });
}

function metaFromChat(chat: Chat, createdAt: number, now: number): SessionMeta {
  return {
    title: chat.title,
    contextTokens: chat.contextTokens,
    plan: chat.plan,
    summary: chat.summary,
    compactedUpTo: chat.compactedUpTo,
    compactions: chat.compactions,
    fileHistory: chat.fileHistory,
    model: chat.model,
    permissionMode: chat.permissionMode,
    worktree: chat.worktree,
    worktreePending: chat.worktree ? undefined : chat.worktreePending,
    environmentId: chat.environmentId,
    parentId: chat.parentId,
    effort: chat.effort,
    goal: chat.goal,
    usageTotals: chat.usageTotals,
    ...projectFieldsOf(chat),
    createdAt,
    updatedAt: now,
  };
}

/** How many times a save reads the transcript again because it changed while being merged. */
const MERGE_TRIES = 3;

/** Writes the chat's transcript over the version it comes from. One changed since by another PC (an
 *  `ssh://` project), or never compared with, is read and merged first, here and in the chat in
 *  memory, so neither loses messages. Returns the chat as written, or null when it couldn't be. */
async function writeTranscript(workspace: string, asked: Chat, predatesMerge: boolean): Promise<Chat | null> {
  let chat = asked;
  let merge = predatesMerge;
  for (let i = 0; i <= MERGE_TRIES; i++) {
    if (merge) {
      const saved = await loadSession(workspace, chat.id, { quiet: true });
      // A copy from before a merge doesn't come from the version known now: it's all kept.
      if (saved) {
        chat = mergeSessionCopies(chat, saved, predatesMerge ? undefined : syncedTranscript(chat.id)?.sig);
        predatesMerge = false;
        mergeReadSession(saved);
      }
    }
    const messages = withoutOldToolImages(chat.messages);
    const sig = conversationSig(messages);
    const known = syncedTranscript(chat.id);
    const write =
      (await writeTail(workspace, chat.id, messages, sig, known)) ??
      (await invoke<TranscriptSave | null>("nyxs_session_write_transcript", {
        workspace,
        sessionId: chat.id,
        content: linesOf(messages),
        known: known ? { len: known.len, mtime: known.mtime } : null,
      }));
    if (!write?.changedElsewhere) {
      if (write?.stamp) {
        const written = { ...write.stamp, sig };
        ownWrites.set(chat.id, written);
        setSyncedTranscript(chat.id, written);
      }
      return chat;
    }
    merge = true;
  }
  console.warn(`[sessions] ${chat.id} keeps changing elsewhere, not saving over it`);
  return null;
}

const linesOf = (messages: ChatMessage[]): string => messages.map((m) => `${messageLine(m)}\n`).join("");

/** Each transcript as this window last wrote it. One read from disk isn't here: its lines may not be
 *  the ones `messageLine` gives (a broken one skipped, a message saved twice). */
const ownWrites = new Map<string, SyncedTranscript>();

/** Saves the chat by sending only the messages after the ones its transcript already has: a running
 *  reply is saved every second, and the pictures pasted before it went over IPC each time. Null when
 *  it has to be sent whole: not over this window's own last write, nothing before the change, a
 *  remote project, or the backend no longer holds what goes before. */
async function writeTail(
  workspace: string,
  sessionId: string,
  messages: ChatMessage[],
  sig: string,
  known: SyncedTranscript | undefined,
): Promise<TranscriptSave | null> {
  const own = ownWrites.get(sessionId);
  if (!known || !sameStamp(own, known) || own?.sig !== known.sig || workspace.startsWith("ssh://")) return null;
  const keep = sharedStart(known.sig, sig);
  if (!keep) return null;
  try {
    const write = await invoke<TranscriptSave | null>("nyxs_session_write_tail", {
      workspace,
      sessionId,
      keep,
      tail: linesOf(messages.slice(keep)),
      known: { len: known.len, mtime: known.mtime },
    });
    return write && !write.needsWhole ? write : null;
  } catch (e) {
    console.warn(`[sessions] couldn't save the end of ${sessionId}, sending it whole:`, e);
    return null;
  }
}

/** What `nyxs_session_write_transcript` and `nyxs_session_write_tail` answer. */
interface TranscriptSave {
  stamp: TranscriptStamp | null;
  /** The file isn't the version known here: nothing was written. */
  changedElsewhere: boolean;
  /** Only for a tail: nothing was written, and the transcript has to be sent whole. */
  needsWhole?: boolean;
}

/** Brings the chat in memory up to date with its session's transcript when that changed since the
 *  version the chat comes from. Rejects when it can't be looked at (a machine that's off). */
export async function pullSession(workspace: string | null, sessionId: string): Promise<void> {
  if (!isTauri || !workspace || deletedSessions.has(sessionId)) return;
  await withMetaLock(workspace, sessionId, async () => {
    const read = await invoke<SessionFiles>("nyxs_session_read_meta", { workspace, sessionId, withStamp: true, slim: true });
    if (read.error) throw new Error(read.error);
    if (!read.stamp || sameStamp(read.stamp, syncedTranscript(sessionId))) return;
    const saved = await loadSession(workspace, sessionId, { quiet: true });
    if (saved && !deletedSessions.has(sessionId)) mergeReadSession(saved);
  });
}

export async function saveSession(
  workspace: string | null,
  asked: Chat,
  now: number,
): Promise<void> {
  if (!isTauri || !workspace || deletedSessions.has(asked.id)) return;
  const merges = sessionMerges(asked.id);
  // Asked for with the chat as it was before a merge: it's all kept, over nothing.
  const predates = mergeUnapplied(asked.id) || wasReplaced(asked.messages);

  // The transcript is written under the lock too, so a delete queued behind it removes it and a
  // save queued behind a delete writes nothing.
  await withMetaLock(workspace, asked.id, async () => {
    if (deletedSessions.has(asked.id)) return;
    const chat = await writeTranscript(workspace, asked, predates || wasReplaced(asked.messages) || sessionMerges(asked.id) !== merges);
    if (!chat) return;
    await editSessionMeta(workspace, chat.id, (existing) => ({
      ...metaFromChat(chat, existing?.createdAt ?? now, now),
      archived: existing?.archived,
      archivedAt: existing?.archivedAt,
      prs: existing?.prs,
      prBranch: existing?.prBranch,
      prPushed: existing?.prPushed,
      wrapUp: savedWrapUp(chat.id, existing?.wrapUp),
      // The turn's end writes them too (patchSessionMeta): a chat that hadn't seen it yet keeps them.
      usageTotals: latestTotals(chat.usageTotals, readTotals(existing?.usageTotals)),
    }));
  });
}

export async function setSessionArchived(
  workspace: string | null,
  sessionId: string,
  archived: boolean,
  archivedAt = 0,
): Promise<void> {
  if (!workspace) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(
      workspace,
      sessionId,
      (meta) => meta && { ...meta, archived, archivedAt: archived ? archivedAt || meta.archivedAt : undefined },
    );
  });
}

export async function setSessionPrBranch(
  workspace: string | null,
  sessionId: string,
  branch: string,
): Promise<void> {
  if (!workspace || !branch) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) =>
      !meta || (meta.prBranch === branch && meta.prPushed) ? null : { ...meta, prBranch: branch, prPushed: true },
    );
  });
}

/** Rewrites the session's PR list (see sessionPrLinks.linkSessionPr). Nothing is written when
 *  `update` leaves it as it was. */
export async function updateSessionPrLinks(
  workspace: string | null,
  sessionId: string,
  update: (prs: SessionPrLink[]) => SessionPrLink[],
): Promise<void> {
  if (!workspace) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) => {
      if (!meta) return null;
      const prs = update(meta.prs ?? []);
      return JSON.stringify(prs) === JSON.stringify(meta.prs ?? []) ? null : { ...meta, prs };
    });
  });
}

export interface SessionPrState {
  createdAt: number;
  prs: SessionPrLink[];
  /** The old-style link by branch, when the session has one it recorded itself. */
  legacyBranch: string | null;
}

/** What the session is linked to: its PRs and an old-style branch link. */
export async function sessionPrState(workspace: string | null, sessionId: string): Promise<SessionPrState | null> {
  if (!workspace) return null;
  const meta = await readSessionMeta(workspace, sessionId, true).catch(() => null);
  if (!meta) return null;
  return {
    createdAt: meta.createdAt,
    prs: meta.prs ?? [],
    legacyBranch: meta.prPushed && meta.prBranch ? meta.prBranch : null,
  };
}

/** Moves a session under another one (CreateSession's parent), or to the top level. */
export async function setSessionParent(
  workspace: string | null,
  sessionId: string,
  parentId: string | undefined,
): Promise<void> {
  if (!workspace) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) => (!meta || meta.parentId === parentId ? null : { ...meta, parentId }));
  });
}

/** Changes a session's project fields (a thread's status) without its transcript, for a session
 *  whose messages aren't loaded. A loaded one is saved with them as well (see metaFromChat). */
export async function patchSessionProjectFields(
  workspace: string | null,
  sessionId: string,
  patch: ProjectSessionFields,
): Promise<void> {
  if (!workspace) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) => meta && { ...meta, ...patch });
  });
}

/** Changes fields of a saved session's meta (a thread's settings with its title, model and
 *  effort). Nothing is written for a session that isn't on disk, and a deleted one stays deleted:
 *  the backend refuses to write its meta. Keys set to `undefined` are removed. */
export async function patchSessionMeta(
  workspace: string | null,
  sessionId: string,
  patch: Partial<Pick<SessionMeta, "title" | "model" | "effort" | "threadSettings" | "usageTotals">>,
): Promise<void> {
  if (!workspace || deletedSessions.has(sessionId)) return;
  await withMetaLock(workspace, sessionId, async () => {
    await editSessionMeta(workspace, sessionId, (meta) => {
      if (!meta) return null;
      const next: Record<string, unknown> = { ...meta, ...patch };
      for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
      return next as unknown as SessionMeta;
    });
  });
}

/** The files a saved session edited (its file history), absolute paths. */
export async function sessionTrackedFiles(workspace: string, sessionId: string): Promise<string[]> {
  const meta = await readSessionMeta(workspace, sessionId).catch(() => null);
  return meta?.fileHistory?.trackedFiles ?? [];
}

/** A saved session's file history, read from its meta alone (the transcript isn't needed). */
export async function sessionFileHistory(workspace: string, sessionId: string): Promise<Chat["fileHistory"] | null> {
  const meta = await readSessionMeta(workspace, sessionId).catch(() => null);
  return meta?.fileHistory ?? null;
}

/** `version`: what `nyxs_session_save_meta` writes over (none from a backend without it). */
type MetaRead =
  | { status: "missing"; raw: string; version?: string }
  | { status: "ok"; meta: SessionMeta; raw: string; version?: string }
  | { status: "unreadable"; error: string };

/** What `nyxs_session_read` answers. With `error` set, both files are empty and aren't the session. */
interface SessionFiles {
  transcript: string;
  meta: string;
  error?: string | null;
  /** The session's folder on this PC (none for a remote project). */
  dir?: string | null;
  /** The transcript's, when asked for (`withStamp`). */
  stamp?: TranscriptStamp | null;
  /** The meta's, which a save names to be written over that one only. */
  version?: string | null;
}

/** `slim`: without its file history, for what doesn't need it. */
async function readSessionMetaChecked(workspace: string, sessionId: string, slim = false): Promise<MetaRead> {
  let meta: string;
  let version: string | undefined;
  try {
    // Only the meta: the whole transcript came over IPC with it on every save and rename.
    const read = await invoke<SessionFiles>("nyxs_session_read_meta", { workspace, sessionId, ...(slim ? { slim } : {}) });
    if (read.error) return { status: "unreadable", error: read.error };
    meta = read.meta;
    version = typeof read.version === "string" ? read.version : undefined;
  } catch (e) {
    return { status: "unreadable", error: String(e) };
  }
  if (!meta.trim()) return { status: "missing", raw: meta, version };
  try {
    const parsed = JSON.parse(meta) as SessionMeta | null;
    if (!parsed || typeof parsed !== "object") return { status: "unreadable", error: "not a JSON object" };
    return { status: "ok", meta: parsed, raw: meta, version };
  } catch (e) {
    return { status: "unreadable", error: String(e) };
  }
}

/** The session's meta, or null when it has none or it couldn't be read: either way, callers
 *  that edit it leave it alone. */
async function readSessionMeta(
  workspace: string,
  sessionId: string,
  slim = false,
): Promise<SessionMeta | null> {
  const read = await readSessionMetaChecked(workspace, sessionId, slim);
  return read.status === "ok" ? read.meta : null;
}

/** What `nyxs_session_read_tail` and `nyxs_session_read_before` answer: lines of the transcript
 *  in file order, the cursor of the page before them (0 at the start), and the file they're from. */
interface TranscriptPage {
  lines: string[];
  start: number;
  len: number;
  mtime: number;
}

/** Messages per page: the last page shows first, so the chat a user opens is at its end. */
const TAIL_MESSAGES = 200;
const PAGE_MESSAGES = 500;

function parseLines(lines: string[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      messages.push({ ...(JSON.parse(line) as ChatMessage), streaming: false });
    } catch {
      // Skip a corrupt line rather than losing the whole transcript.
    }
  }
  return messages;
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

/** The transcript's messages, read and parsed a page at a time from its end, with the window
 *  free to draw between pages: in one piece, a long session froze it while it came over IPC and
 *  was parsed. `null` when it can't be read that way (the file changed between pages, an older
 *  backend): the caller reads it whole. */
async function readTranscriptPaged(
  workspace: string,
  sessionId: string,
  onTail?: (messages: ChatMessage[]) => void,
): Promise<{ messages: ChatMessage[]; stamp: TranscriptStamp | null } | null> {
  try {
    let page = await invoke<TranscriptPage>("nyxs_session_read_tail", { workspace, sessionId, limit: TAIL_MESSAGES });
    const pages = [parseLines(page.lines)];
    if (page.start > 0) onTail?.(withoutRepeated(pages[0]));
    while (page.start > 0) {
      await yieldToUi();
      const { start: cursor, len, mtime } = page;
      page = await invoke<TranscriptPage>("nyxs_session_read_before", { workspace, sessionId, cursor, len, mtime, limit: PAGE_MESSAGES });
      pages.unshift(parseLines(page.lines));
    }
    // No time: there's no file.
    return { messages: pages.flat(), stamp: page.mtime ? { len: page.len, mtime: page.mtime } : null };
  } catch {
    return null;
  }
}

/** Throws, and tells the user, when the session's files are there but couldn't be read, rather
 *  than answering with an empty session that the next save would write over the real one.
 *  `onTail`: a long transcript is read a page at a time from its end, and this gets the session
 *  with its last page as soon as that's read (not called when one page holds it all). */
export async function readSession(
  workspace: string | null,
  sessionId: string,
  onTail?: (partial: Chat) => void,
): Promise<Chat | null> {
  return loadSession(workspace, sessionId, { onTail });
}

/** `quiet`: no notice when it can't be read, for a session open from this PC's copy. */
async function loadSession(
  workspace: string | null,
  sessionId: string,
  { onTail, quiet }: { onTail?: (partial: Chat) => void; quiet?: boolean },
): Promise<Chat | null> {
  if (!isTauri || !workspace) return null;
  const unreadable = (folder: string | null, e: unknown): never => {
    if (!quiet) showFileNotice({ kind: "unreadableSession", folder });
    throw e;
  };
  let read: SessionFiles;
  try {
    read = await invoke<SessionFiles>("nyxs_session_read_meta", { workspace, sessionId });
  } catch (e) {
    return unreadable(null, e);
  }
  if (read.error) return unreadable(read.dir ?? null, new Error(read.error));
  const { meta } = read;

  let m: SessionMeta | null = null;
  let parsed = !meta.trim();
  if (!parsed) {
    try {
      m = JSON.parse(meta) as SessionMeta;
      parsed = true;
    } catch {
      m = null;
    }
  }
  // Read whole, the meta tells which file history it holds: the chat's next save, with the same,
  // doesn't send it again.
  if (parsed && typeof read.version === "string") metaHistories.set(sessionId, { version: read.version, fileHistory: m?.fileHistory });
  const chatWith = (messages: ChatMessage[]): Chat => ({
    id: sessionId,
    title: m?.title ?? "",
    messages,
    contextTokens: m?.contextTokens,
    plan: m?.plan,
    summary: m?.summary,
    compactedUpTo: m?.compactedUpTo,
    compactions: m?.compactions,
    fileHistory: m?.fileHistory,
    model: m?.model,
    permissionMode: m?.permissionMode,
    worktree: m?.worktree,
    worktreePending: m?.worktree ? undefined : m?.worktreePending,
    environmentId: m?.environmentId,
    parentId: m?.parentId,
    effort: m?.effort,
    goal: m?.goal,
    usageTotals: readTotals(m?.usageTotals),
    ...projectFieldsOf(m),
  });

  const paged = await readTranscriptPaged(workspace, sessionId, onTail && ((tail) => onTail(chatWith(tail))));
  let messages = paged?.messages;
  if (!messages) {
    let whole: SessionFiles;
    try {
      whole = await invoke<SessionFiles>("nyxs_session_read", { workspace, sessionId });
    } catch (e) {
      return unreadable(null, e);
    }
    if (whole.error) return unreadable(whole.dir ?? null, new Error(whole.error));
    messages = parseLines(whole.transcript.split(/\r?\n/));
  }
  if (!messages.length && !meta.trim()) return null;
  const chat = chatWith(withoutRepeated(messages));
  if (paged?.stamp) setReadStamp(chat, paged.stamp);
  return chat;
}

/** What a saved session spent, for the Usage page's history: its model and, per reply, when it
 *  ran and its tokens. Quiet on purpose: a file that can't be read is skipped (null), with no
 *  notice, since nobody opened it. */
export async function readSessionUsage(
  workspace: string | null,
  sessionId: string,
): Promise<{ model?: string; replies: { at: number; usage: NonNullable<ChatMessage["usage"]> }[] } | null> {
  if (!isTauri || !workspace) return null;
  try {
    const whole = await invoke<SessionFiles>("nyxs_session_read", { workspace, sessionId });
    if (whole.error) return null;
    let model: string | undefined;
    try {
      model = (JSON.parse(whole.meta || "{}") as SessionMeta).model;
    } catch {
      model = undefined;
    }
    const replies: { at: number; usage: NonNullable<ChatMessage["usage"]> }[] = [];
    for (const m of parseLines(whole.transcript.split(/\r?\n/))) {
      const at = m.startedAt ?? m.createdAt;
      if (m.role === "assistant" && m.usage && typeof at === "number") replies.push({ at, usage: m.usage });
    }
    return { model, replies };
  } catch {
    return null;
  }
}

/** A row of `nyxs_list_sessions`. `meta` holds only the fields the list reads (LISTED_FIELDS in
 *  sessions.rs): a field read here is added there too. */
interface RawSummary {
  id: string;
  meta: string;
  modifiedAt: number;
  messageCount: number;
  gitBranch?: string | null;
}

/** Each session's row as last listed, with what it was made from. The list is read after every
 *  reply: a session that didn't change keeps its object, so the new list can be told from the old
 *  one by its rows' identity (useSessionList) rather than by serializing both. */
const listedRows = new Map<string, { from: string; row: SessionSummary }>();
/** Each row with its folder (listSessionsByState), kept with the row for the same reason. */
const rowsInFolder = new WeakMap<SessionSummary, SessionSummary>();

export async function listSessions(workspace: string | null): Promise<SessionSummary[]> {
  if (!isTauri || !workspace) return [];
  let raw: RawSummary[];
  try {
    raw = await invoke<RawSummary[]>("nyxs_list_sessions", { workspace });
  } catch {
    return [];
  }
  return raw.map((s) => {
    const key = `${workspace}\n${s.id}`;
    const from = `${s.modifiedAt}\n${s.messageCount}\n${s.gitBranch ?? ""}\n${s.meta}`;
    const last = listedRows.get(key);
    if (last?.from === from) return last.row;
    const row = summaryOf(s);
    listedRows.set(key, { from, row });
    return row;
  });
}

function summaryOf(s: RawSummary): SessionSummary {
  let title = "";
  let createdAt = s.modifiedAt;
  let archived = false;
  let prs: SessionPrLink[] | undefined;
  let prBranch: string | undefined;
  let prPushed = false;
  let archivedAt: number | undefined;
  let worktree: Chat["worktree"];
  let parentId: string | undefined;
  let wrapUp: WrapUpStatus | undefined;
  let usageTotals: TokenTotals | undefined;
  let project: ProjectSessionFields = {};
  if (s.meta) {
    try {
      const m = JSON.parse(s.meta) as Partial<SessionMeta>;
      title = m.title ?? "";
      createdAt = m.createdAt ?? s.modifiedAt;
      archived = m.archived === true;
      prs = Array.isArray(m.prs) && m.prs.length ? m.prs : undefined;
      prBranch = m.prBranch;
      prPushed = m.prPushed === true;
      archivedAt = m.archivedAt;
      worktree = m.worktree;
      parentId = m.parentId;
      wrapUp = wrapUpStatusOf(m.wrapUp);
      usageTotals = readTotals(m.usageTotals);
      project = projectFieldsOf(m);
    } catch {
      /* keep fallbacks */
    }
  }
  return {
    id: s.id,
    title,
    createdAt,
    modifiedAt: s.modifiedAt,
    messageCount: s.messageCount,
    gitBranch: s.gitBranch ?? undefined,
    archived,
    prs,
    prBranch,
    prPushed,
    archivedAt,
    worktree,
    parentId,
    wrapUp,
    ...(usageTotals ? { usageTotals } : {}),
    ...project,
  };
}

/** The sessions of these folders, the active and the archived apart, newest first. Each folder
 *  is listed once: asking for the two lists separately listed every folder twice. */
export async function listSessionsByState(
  workspaces: Iterable<string | null>,
): Promise<{ active: SessionSummary[]; archived: SessionSummary[] }> {
  const unique = Array.from(new Set(Array.from(workspaces).filter((w): w is string => !!w)));
  const inFolder = (s: SessionSummary, ws: string): SessionSummary => {
    let row = rowsInFolder.get(s);
    if (row?.workspace !== ws) {
      row = { ...s, workspace: ws };
      rowsInFolder.set(s, row);
    }
    return row;
  };
  const lists = await Promise.all(unique.map(async (ws) => (await listSessions(ws)).map((s) => inFolder(s, ws))));
  const all = lists
    .flat()
    .filter((s) => !deletedSessions.has(s.id))
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
  return { active: all.filter((s) => !s.archived), archived: all.filter((s) => s.archived) };
}

export async function deleteSession(
  workspace: string | null,
  sessionId: string,
): Promise<void> {
  deletedSessions.add(sessionId);
  ownWrites.delete(sessionId);
  metaHistories.delete(sessionId);
  if (!isTauri || !workspace) return;
  await withMetaLock(workspace, sessionId, () => invoke("nyxs_session_delete", { workspace, sessionId }));
  refreshRoom(workspace);
}

/** Brings back a session whose delete the user undid. False when its files are gone already. */
export async function restoreSession(workspace: string | null, sessionId: string): Promise<boolean> {
  if (!isTauri || !workspace) return false;
  // Behind the delete in the same queue. Its id is free again only once the files are back, so a
  // late save of the stopped turn can't write in between.
  return withMetaLock(workspace, sessionId, async () => {
    const back = await invoke<boolean>("nyxs_session_restore", { workspace, sessionId });
    if (back) {
      deletedSessions.delete(sessionId);
      refreshRoom(workspace);
    }
    return back;
  });
}

/** The session and, with `withNested`, every session nested under it. */
export function sessionFamilyIds(id: string, withNested: boolean, sessions: SessionSummary[]): string[] {
  return withNested ? [id, ...descendantsOf(id, sessions).map((s) => s.id)] : [id];
}

/** Deletes a session and, with `withNested`, every session nested under it. Otherwise its
 *  children move up to its own parent (or the top level). Returns what was deleted. */
export async function deleteSessionFamily(
  id: string,
  withNested: boolean,
  sessions: SessionSummary[],
  fallbackWorkspace: string | null,
): Promise<{ removed: string[]; newParent: string | undefined }> {
  const wsOf = (sid: string) => sessions.find((s) => s.id === sid)?.workspace ?? fallbackWorkspace;
  const newParent = sessions.find((s) => s.id === id)?.parentId;
  const removed = sessionFamilyIds(id, withNested, sessions);
  for (const sid of removed) deletedSessions.add(sid);
  if (!withNested) {
    for (const child of sessions.filter((s) => s.parentId === id)) {
      await setSessionParent(wsOf(child.id), child.id, newParent).catch(() => undefined);
    }
  }
  for (const sid of removed) await deleteSession(wsOf(sid), sid);
  return { removed, newParent };
}

export interface RewindPoint {
  messageId: string;
  index: number;
  fileCount: number;
}

export function canRewindSession(
  fileHistory: SerializedFileHistory | null | undefined,
): boolean {
  return (
    (fileHistory?.snapshots?.length ?? 0) > 0 && (fileHistory?.trackedFiles?.length ?? 0) > 0
  );
}

export function sessionRewindPoints(
  fileHistory: SerializedFileHistory | null | undefined,
): RewindPoint[] {
  const state = deserializeFileHistory(fileHistory ?? null);
  return state.snapshots.map((snap, index) => ({
    messageId: snap.messageId,
    index,
    fileCount: Object.keys(snap.trackedFileBackups).length,
  }));
}

export async function rewindSessionFiles(
  workspace: string | null,
  sessionId: string,
  fileHistory: SerializedFileHistory | null | undefined,
  toMessageId?: string,
): Promise<{ changed: number; kept: string[]; failed?: string[]; messageId: string } | null> {
  if (!isTauri || !workspace) return null;

  let state = deserializeFileHistory(fileHistory ?? null);
  if (state.snapshots.length === 0 || state.trackedFiles.size === 0) return null;

  const messageId = toMessageId ?? state.snapshots[0].messageId;
  if (!fileHistoryCanRestore(state, messageId)) return null;

  const update: UpdateFileHistory = (updater) => {
    state = updater(state);
  };

  // A worktree session's turns ran, and kept their backups and snapshots, in its worktree.
  const dir = (await readSessionMeta(workspace, sessionId, true).catch(() => null))?.worktree?.path ?? workspace;
  const { changed, kept, failed } = await fileHistoryRewind(update, dir, sessionId, messageId);
  if (failed?.length) showFileNotice({ kind: "rewindFailed", files: failed });
  return { changed, kept, ...(failed ? { failed } : {}), messageId };
}
