import { useCallback, useEffect, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { placeDiffComments } from "@/lib/diffComments";
import { classifyGitFailure, runGit, type GitFailure } from "@/lib/gitErrors";
import { LIST_NEW, readNewFiles, type NewFile } from "@/lib/gitNewFiles";
import { DIFF_FLAGS, PLAIN_PATHS, defaultBaseRef, resolveDiffBase, type DiffMode } from "@/lib/gitBase";
import { parseShortstat } from "@/lib/gitState";
import { LruMap } from "@/lib/lruMap";
import { isRemotePath } from "@/lib/remote";
import { readWorkspaceLines } from "@/lib/workspaceText";
import { comparePaths, newFileHunks, parseNumstat, parsePatch, parseWholeFiles, type DiffFile, type NumstatEntry } from "./parse";

export interface Loaded {
  branch: string;
  files: DiffFile[];
  /** The mode the files were read in, and the default branch "All branch changes" compares with. */
  mode: DiffMode;
  baseRef: string | null;
  /** The lines added and removed, when `files` isn't all of them: past some hundred thousand. */
  totals?: { added: number; removed: number };
}

const READ_TIMEOUT_MS = 20_000;

type LineTotals = { added: number; removed: number };

/** What a git run that lists files prints: whole on this PC (up to 8 MB, then `cut`), and only
 *  its two ends in a remote folder (see `splitCut`). A `--numstat` on this PC also brings the
 *  lines all its files add and remove, when git printed it to the end. */
async function gitList(workspace: string, args: string[]): Promise<{ text: string; cut: boolean; totals?: LineTotals }> {
  if (!isRemotePath(workspace)) return invoke("agent_git_list", { args, cwd: workspace, timeoutMs: READ_TIMEOUT_MS });
  const r = await runGit(workspace, args);
  return { text: r.stdout, cut: false };
}

/** The files git doesn't track yet, each with its whole text as added lines, or to be read when
 *  it's shown past the first ones (`later`). They don't depend on the base, so `readChanges`
 *  starts them before it knows it. */
export async function untrackedChanges(workspace: string): Promise<DiffFile[]> {
  const untracked = await gitList(workspace, LIST_NEW);
  const newPaths = untracked.text.split("\0").filter(Boolean);
  const read: (NewFile | null)[] = await readNewFiles(workspace, newPaths).catch(() => []);
  const onDemand = !isRemotePath(workspace);
  return newPaths.map((path, i): DiffFile => {
    const f = read[i];
    const unread = !f || (!f.binary && f.text === undefined);
    return {
      path,
      added: f?.lines ?? 0,
      removed: 0,
      hunks: f?.text ? newFileHunks(f.text) : [],
      binary: f?.binary || undefined,
      // One that couldn't be read just now (another program had it open) is tried again when shown.
      ...(unread && onDemand && !f?.long ? { missing: false, later: f?.stamp ?? "" } : { missing: unread }),
    };
  });
}

/** The changed files against `base` (see resolveDiffBase), with the Git bar's diff options so
 *  the counts are the bar's. `untracked` is `untrackedChanges` already under way, if it is. */
export async function loadChanges(
  workspace: string,
  hideWhitespace: boolean,
  base: string,
  untracked: Promise<DiffFile[]> = untrackedChanges(workspace),
): Promise<Pick<Loaded, "files" | "totals">> {
  const options = [...DIFF_FLAGS, ...(hideWhitespace ? ["-w"] : []), base];
  // Two runs at once: a single one for both (`--numstat -p`) compares the files twice in a row.
  const list = gitList(workspace, ["--no-optional-locks", ...PLAIN_PATHS, "diff", "--numstat", ...options]);
  const statsRun = list.then((r) => parseNumstat(r.text));
  const [{ cut, totals }, stats, patches, newFiles] = await Promise.all([
    list,
    statsRun,
    isRemotePath(workspace) ? remotePatches(workspace, options, statsRun) : localPatches(workspace, options),
    untracked,
  ]);
  const files: DiffFile[] = stats.map((n) => {
    const p = patches.get(n.path);
    return { path: n.path, ...(n.from !== undefined ? { from: n.from } : {}), added: n.added, removed: n.removed, hunks: p?.hunks ?? [], binary: n.binary || p?.binary, missing: !p && !n.binary };
  });
  for (const f of newFiles) files.push(f);
  files.sort((a, b) => comparePaths(a.path, b.path));
  if (!cut) return { files };
  // Their sum would fall short of what the Git bar counts. Asking git again compares every file
  // once more, so only when the list couldn't count them all.
  const whole: LineTotals = totals ?? parseShortstat((await runGit(workspace, ["--no-optional-locks", "diff", "--shortstat", ...options])).stdout);
  return { files, totals: { added: newFiles.reduce((n, f) => n + f.added, whole.added), removed: whole.removed } };
}

type Patches = Map<string, Pick<DiffFile, "hunks" | "binary">>;

/** The changed files' patches in a folder on this PC: the whole diff in one git run, without the
 *  files whose patch is too big to show (`git_patch.rs`). */
async function localPatches(workspace: string, options: string[]): Promise<Patches> {
  const args = ["--no-optional-locks", ...PLAIN_PATHS, "diff", ...options];
  return parsePatch(await invoke<string>("agent_git_patch", { args, cwd: workspace, timeoutMs: READ_TIMEOUT_MS }));
}

/** The same in a remote folder, where a git run returns only the two ends of a long output: the
 *  files that were cut are read again. */
async function remotePatches(workspace: string, options: string[], stats: Promise<NumstatEntry[]>): Promise<Patches> {
  const patch = await runGit(workspace, ["--no-optional-locks", ...PLAIN_PATHS, "diff", ...options]);
  const { patches, cut } = parseWholeFiles(patch.stdout);
  if (cut) {
    const unread = (await stats).filter((n) => !n.binary && !patches.has(n.path));
    await readCutPatches(workspace, ["--no-optional-locks", "--literal-pathspecs", ...PLAIN_PATHS, "diff", ...options], unread, patches);
  }
  return patches;
}

/** Changed lines one batch of files may have, so their patches fit in what a git run returns
 *  (its first and last 256 KB). A file with more goes alone. */
const BATCH_LINES = 3000;
/** Characters of paths per batch: a Windows command line holds 32k. */
const BATCH_PATH_CHARS = 8000;
/** Git runs a load may add for the patches its first read cut, and how many at once. Past them
 *  the files left stay unread. */
const MAX_EXTRA_RUNS = 16;
const EXTRA_RUNS_AT_ONCE = 4;

/** The patches the first read cut out, read again in batches of files (`git diff … -- paths`)
 *  into `patches`. A batch cut again reads its files left one by one; a file cut on its own
 *  has a patch too big to show, and stays without one. */
async function readCutPatches(
  workspace: string,
  diff: string[],
  unread: NumstatEntry[],
  patches: Patches,
): Promise<void> {
  const queue: NumstatEntry[][] = [];
  let batch: NumstatEntry[] = [];
  let lines = 0;
  let chars = 0;
  for (const f of unread) {
    const n = f.added + f.removed;
    const c = f.path.length + (f.from?.length ?? 0);
    if (batch.length && (lines + n > BATCH_LINES || chars + c > BATCH_PATH_CHARS)) {
      queue.push(batch);
      batch = [];
      lines = 0;
      chars = 0;
    }
    batch.push(f);
    lines += n;
    chars += c;
  }
  if (batch.length) queue.push(batch);
  let runs = 0;
  const worker = async () => {
    while (queue.length && runs < MAX_EXTRA_RUNS) {
      runs++;
      const files = queue.shift()!;
      // A rename is found only with both of its paths.
      const paths = files.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
      const r = await runGit(workspace, [...diff, "--", ...paths]).catch(() => null);
      if (!r || r.code !== 0) continue;
      const read = parseWholeFiles(r.stdout);
      for (const f of files) {
        const p = read.patches.get(f.path);
        if (p) patches.set(f.path, p);
      }
      if (read.cut && files.length > 1) queue.push(...files.filter((f) => !patches.has(f.path)).map((f) => [f]));
    }
  };
  await Promise.all(Array.from({ length: EXTRA_RUNS_AT_ONCE }, worker));
}

/** The default branch per folder: it rarely changes, and looking it up costs up to five git
 *  runs (~165 ms each on Windows) before anything else can start. Looked up again after a while. */
const BASE_REF_TTL_MS = 60_000;
const baseRefs = new Map<string, { at: number; ref: Promise<string | null> }>();
function cachedBaseRef(workspace: string): Promise<string | null> {
  const hit = baseRefs.get(workspace);
  if (hit && Date.now() - hit.at < BASE_REF_TTL_MS) return hit.ref;
  const ref = defaultBaseRef(workspace).catch(() => null);
  baseRefs.set(workspace, { at: Date.now(), ref });
  return ref;
}

export type ReadChanges = { ok: true; loaded: Loaded } | { ok: false; failure: GitFailure };

/** What the changes view shows for a folder and mode. What doesn't depend on another step runs
 *  at once: each git run is a new process, and one after another they took about a second. */
export async function readChanges(workspace: string, mode: DiffMode, hideWhitespace: boolean): Promise<ReadChanges> {
  const untracked = untrackedChanges(workspace).catch(() => [] as DiffFile[]);
  const baseRef = cachedBaseRef(workspace);
  const head = await runGit(workspace, ["--no-optional-locks", "rev-parse", "--abbrev-ref", "HEAD"]);
  let headFailure = head.code !== 0 ? classifyGitFailure(head.stderr) : null;
  let branch = head.stdout.trim();
  if (headFailure?.kind === "no-commits") {
    const sym = await runGit(workspace, ["symbolic-ref", "--short", "HEAD"]);
    branch = sym.code === 0 ? sym.stdout.trim() : "";
    headFailure = null;
  }
  if (headFailure) return { ok: false, failure: headFailure };
  const base = await resolveDiffBase(workspace, mode, !!branch && head.code === 0, baseRef);
  const [{ files, totals }, showUnfolded] = await Promise.all([loadChanges(workspace, hideWhitespace, base.base, untracked), readUnfolded(workspace)]);
  await placeDiffComments(workspace, files);
  showUnfolded();
  const loaded: Loaded = { branch, files, mode: base.mode, baseRef: base.baseRef, totals };
  lastLoaded.set(`${workspace}|${mode}`, loaded);
  return { ok: true, loaded };
}

/** Reads in progress, by folder, mode and whitespace option: the view opening while its read
 *  started from the button is still running waits for that one instead of starting another. */
const inFlight = new Map<string, Promise<ReadChanges>>();
export function readChangesShared(workspace: string, mode: DiffMode, hideWhitespace: boolean): Promise<ReadChanges> {
  const key = `${workspace}|${mode}|${hideWhitespace}`;
  const running = inFlight.get(key);
  if (running) return running;
  const read = readChanges(workspace, mode, hideWhitespace).finally(() => inFlight.delete(key));
  inFlight.set(key, read);
  return read;
}

/** Starts reading a folder's changes before the view opens (the pointer is on its button), so
 *  it opens with them. */
export function prefetchChanges(workspace: string | null, mode: DiffMode, hideWhitespace: boolean): void {
  if (workspace) void readChangesShared(workspace, mode, hideWhitespace).catch(() => undefined);
}

/** Folders and modes whose last result is kept. Each is a whole diff (thousands of files' hunks
 *  in a big change), and every session's worktree is a folder of its own. */
const KEEP_LOADED = 6;

// Last result per folder and mode, so reopening the panel shows it at once while it refreshes.
export const lastLoaded = new LruMap<string, Loaded>(KEEP_LOADED);

/** The files with unfolded lines, each with its text as of the last time the changes were read: a
 *  refresh brings both together, so the lines never mix an old text with new numbers. */
const unfolded = new Map<string, { workspace: string; path: string; users: number; lines?: string[] | null }>();
const textListeners = new Set<() => void>();

/** Reads them; what it returns puts them on screen, for when the diff they go with is there too. */
async function readUnfolded(workspace: string, only?: string): Promise<() => void> {
  const files = [...unfolded.values()].filter((f) => f.workspace === workspace && (only === undefined || f.path === only));
  const read = await Promise.all(files.map((f) => readWorkspaceLines(workspace, f.path).catch(() => null)));
  return () => {
    files.forEach((f, i) => { f.lines = read[i]; });
    if (files.length) for (const l of [...textListeners]) l();
  };
}

/** The lines of a file as it is now, while some of its hidden ones are unfolded (`on`). Null when
 *  it can't be read, undefined until it has been. */
export function useUnfoldedText(workspace: string, path: string, on: boolean): string[] | null | undefined {
  const key = `${workspace}|${path}`;
  useEffect(() => {
    if (!on) return;
    const file = unfolded.get(key) ?? { workspace, path, users: 0 };
    file.users++;
    unfolded.set(key, file);
    if (file.users === 1) void readUnfolded(workspace, path).then((show) => show());
    return () => {
      if (--file.users === 0) unfolded.delete(key);
    };
  }, [on, key, workspace, path]);
  const subscribe = useCallback((l: () => void) => {
    textListeners.add(l);
    return () => { textListeners.delete(l); };
  }, []);
  return useSyncExternalStore(subscribe, () => unfolded.get(key)?.lines);
}
