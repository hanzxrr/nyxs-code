import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";

/** What is known of a change: the absolute paths that changed since the last call, or `null` when
 *  unknown (too many for the event to list, a remote folder, a `git-change`). */
export interface FsChange {
  paths: readonly string[] | null;
}

type ChangeCallback = (change: FsChange) => void;

/** "fs-change": files in the project. "git-change": the repository's state (HEAD, refs, index),
 *  also after a commit, checkout or pull made in an outside terminal. Each project folder has one
 *  native watcher that serves both, running while anyone is subscribed to either; the backend
 *  names the folder in every event, so a chat in the background watching another project never
 *  takes the events away from the one on screen. */
type NativeEvent = "fs-change" | "git-change";
/** "source-change": a file change outside the folders git ignores. */
type ChangeEvent = NativeEvent | "source-change";

interface Root {
  /** The folder as the first subscriber gave it: what the watcher is started with. */
  path: string;
  subscribers: Record<ChangeEvent, Set<ChangeCallback>>;
  count: number;
}

/** The folders someone is subscribed to, by `keyOf`. */
const roots = new Map<string, Root>();
/** The folders the backend is watching now, by `keyOf`, with the path it was started with. */
const applied = new Map<string, string>();
const retries = new Map<string, ReturnType<typeof setTimeout>>();
const listening = new Set<NativeEvent>();
const dispatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** The paths of the events a pending dispatch gathers, by its timer key; `null` once one didn't say. */
const pendingPaths = new Map<string, Set<string> | null>();
let reconciling: Promise<void> = Promise.resolve();

const FS_CHANGE_DEBOUNCE_MS = 200;
/** Past this many paths gathered, a dispatch says "unknown": nobody wants a build's whole list. */
const MAX_DISPATCH_PATHS = 256;
/** A watcher that failed to start (Linux out of inotify watches, a machine not reachable) is
 *  tried again this long after, while someone still wants it. */
const RETRY_MS = 30_000;

/** The same folder however it is written: `/` separators, no trailing slash, and a Windows
 *  drive path case-insensitive. */
function keyOf(path: string): string {
  const key = path.replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  return /^[a-z]:/i.test(key) ? key.toLowerCase() : key;
}

function dispatchChange(event: ChangeEvent, key: string, change: FsChange): void {
  const root = roots.get(key);
  if (!root) return;
  for (const cb of [...root.subscribers[event]]) {
    try {
      cb(change);
    } catch {
      // A misbehaving subscriber must not break the others.
    }
  }
}

/** `fs-change` comes as `{ root, paths?, ignored? }` (`paths`: only when few, see `PAGE_MAX_PATHS`
 *  in `fswatch.rs`; `ignored`: all of them in folders git ignores); `git-change`, and `fs-change`
 *  from before, as the root alone. */
type ChangePayload = string | { root?: unknown; paths?: unknown; ignored?: unknown };

function rootOf(payload: ChangePayload): string | null {
  if (typeof payload === "string") return payload;
  return payload && typeof payload.root === "string" ? payload.root : null;
}

function pathsOf(payload: ChangePayload): string[] | null {
  if (typeof payload !== "object" || !payload || !Array.isArray(payload.paths)) return null;
  return payload.paths.every((p): p is string => typeof p === "string") ? payload.paths : null;
}

function dispatchSoon(event: ChangeEvent, key: string, paths: string[] | null): void {
  const timer = `${event}\n${key}`;
  const pending = dispatchTimers.get(timer);
  if (pending !== undefined) clearTimeout(pending);
  const before = pendingPaths.get(timer);
  const gathered = before === undefined ? new Set<string>() : before;
  if (gathered && paths) for (const p of paths) gathered.add(p);
  pendingPaths.set(timer, gathered && paths && gathered.size <= MAX_DISPATCH_PATHS ? gathered : null);
  dispatchTimers.set(
    timer,
    setTimeout(() => {
      const all = pendingPaths.get(timer);
      dispatchTimers.delete(timer);
      pendingPaths.delete(timer);
      dispatchChange(event, key, { paths: all ? [...all] : null });
    }, FS_CHANGE_DEBOUNCE_MS),
  );
}

function attachListener(event: NativeEvent): void {
  if (listening.has(event)) return;
  listening.add(event);
  void listen<ChangePayload>(event, (e) => {
    const root = rootOf(e.payload);
    if (root === null) return;
    const key = keyOf(root);
    const paths = pathsOf(e.payload);
    dispatchSoon(event, key, paths);
    const ignored = typeof e.payload === "object" && e.payload.ignored === true;
    if (event === "fs-change" && !ignored) dispatchSoon("source-change", key, paths);
  });
}

/** Whether a change may have touched a path `test` accepts: always when the paths aren't known.
 *  Paths reach `test` with `/` separators, as the system reported them (on macOS maybe the
 *  resolved `/private/var/…` form), so match their end rather than a whole path. */
export function changeMayTouch(change: FsChange | undefined, test: (path: string) => boolean): boolean {
  const paths = change?.paths;
  return !paths || paths.some((p) => test(p.replace(/\\/g, "/")));
}

function retryLater(key: string): void {
  if (retries.has(key)) return;
  retries.set(
    key,
    setTimeout(() => {
      retries.delete(key);
      reconcile(key);
    }, RETRY_MS),
  );
}

/** Starts or stops the folder's watcher to match its subscribers. Calls go one after another, and
 *  every change of subscribers queues one, so the last one always sees the final state. */
function reconcile(key: string): void {
  reconciling = reconciling.then(async () => {
    const wanted = roots.get(key);
    const watching = applied.get(key);
    if (wanted && watching === undefined) {
      const started = await invoke("fs_watch_start", { path: wanted.path }).then(
        () => true,
        () => false,
      );
      if (started) applied.set(key, wanted.path);
      else retryLater(key);
    } else if (!wanted && watching !== undefined) {
      applied.delete(key);
      await invoke("fs_watch_stop", { path: watching }).catch(() => {});
    }
  });
}

function subscribe(event: ChangeEvent, workspace: string, cb: ChangeCallback): () => void {
  attachListener(event === "source-change" ? "fs-change" : event);
  const key = keyOf(workspace);
  let root = roots.get(key);
  if (!root) {
    root = { path: workspace, subscribers: { "fs-change": new Set(), "git-change": new Set(), "source-change": new Set() }, count: 0 };
    roots.set(key, root);
  }
  root.subscribers[event].add(cb);
  root.count++;
  reconcile(key);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const r = roots.get(key);
    if (!r) return;
    r.subscribers[event].delete(cb);
    if (--r.count === 0) roots.delete(key);
    reconcile(key);
  };
}

export function subscribeFsChange(workspace: string, cb: ChangeCallback): () => void {
  return subscribe("fs-change", workspace, cb);
}

/** File changes that can change what git says of the project: not those in the folders it ignores,
 *  where a build writes for minutes. For what runs git on every change. */
export function subscribeSourceChange(workspace: string, cb: ChangeCallback): () => void {
  return subscribe("source-change", workspace, cb);
}

export function subscribeGitChange(workspace: string, cb: ChangeCallback): () => void {
  return subscribe("git-change", workspace, cb);
}
