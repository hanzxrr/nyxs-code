import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountScope";
import { parsePrUrl, prRefKey, type PrRef } from "@/lib/sessionPrLinks";
import { gh } from "@/lib/prArchive";

/** Auto-fix turned on for one pull request (its branch), like Claude Code Desktop's per-PR
 *  toggle: Nyxs asks the agent to fix the PR's failing checks, its merge conflicts and new
 *  review comments when the Git bar sees them, and turns on that branch keep the "watch the PR"
 *  instruction. Kept across restarts, with when it was turned on (ms; `true` from before). */
const KEY = "nyxs.prAutoFix.v1";
const listeners = new Set<() => void>();

const keyOf = (workspace: string, branch: string) =>
  `${workspace.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase()}\n${branch}`;

let cache: Record<string, true | number> | null = null;
function read(): Record<string, true | number> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(accountKey(KEY)) || "{}") as Record<string, true | number>;
  } catch {
    cache = {};
  }
  return cache;
}

export function prAutoFixOn(workspace: string | null, branch: string | null | undefined): boolean {
  return !!workspace && !!branch && !!read()[keyOf(workspace, branch)];
}

export function setPrAutoFix(workspace: string, branch: string, on: boolean): void {
  const next = { ...read() };
  if (on) next[keyOf(workspace, branch)] = Date.now();
  else delete next[keyOf(workspace, branch)];
  cache = next;
  try {
    localStorage.setItem(accountKey(KEY), JSON.stringify(next));
  } catch {
    // Still on for this run.
  }
  listeners.forEach((l) => l());
}

export function usePrAutoFix(workspace: string | null, branch: string | null | undefined): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prAutoFixOn(workspace, branch),
  );
}

/** PR head commits whose failed checks the agent was already asked to fix (key → when). Kept
 *  across restarts, or every start would ask again for the same failure. */
const ASKED_KEY = "nyxs.prAutoFixAsked.v1";
const ASKED_MAX = 200;

let askedCache: Record<string, number> | null = null;
function readAsked(): Record<string, number> {
  if (askedCache) return askedCache;
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey(ASKED_KEY)) || "{}") as unknown;
    askedCache = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
  } catch {
    askedCache = {};
  }
  return askedCache;
}

export function ciFixAlreadyAsked(key: string): boolean {
  return key in readAsked();
}

export function noteCiFixAsked(key: string, at = Date.now()): void {
  const entries = Object.entries({ ...readAsked(), [key]: at })
    .sort((a, b) => b[1] - a[1])
    .slice(0, ASKED_MAX);
  askedCache = Object.fromEntries(entries);
  try {
    localStorage.setItem(accountKey(ASKED_KEY), JSON.stringify(askedCache));
  } catch {
    // Still remembered for this run.
  }
}

/** When auto-fix was turned on for the branch: review comments from before don't wake the agent.
 *  One turned on before this was kept counts from the first time it's asked. */
export function prAutoFixSince(workspace: string, branch: string): number {
  const at = read()[keyOf(workspace, branch)];
  if (typeof at === "number") return at;
  if (at === true) setPrAutoFix(workspace, branch, true);
  return Date.now();
}

export interface CiFixCandidate {
  workspace: string | null;
  /** The saved session the Git bar is showing; none for a chat that isn't saved yet. */
  sessionId?: string;
  autoFix: boolean;
  pr: {
    status: string;
    number: number;
    url: string;
    head: string;
    headSha: string;
    ci: { failed: number; pending: number } | null;
  } | null;
  /** The PRs (and old-style branch) the session is linked to. */
  linked: { prs: Pick<PrRef, "host" | "repo" | "number">[]; branch: string | null };
}

/** The key to ask the agent to fix a PR's failed checks under (once per pushed commit), or ""
 *  when it shouldn't be asked: auto-fix is off, the checks haven't finished or passed, or the
 *  bar isn't on the session that opened the PR, since the prompt goes to the chat on screen and
 *  a new, empty chat must not get it. */
export function ciFixKey(c: CiFixCandidate): string {
  const { pr } = c;
  if (!autoFixApplies(c) || !pr) return "";
  if (!pr.ci || pr.ci.failed === 0 || pr.ci.pending > 0) return "";
  return `${c.workspace}\n${pr.number}\n${pr.headSha}`;
}

/** Auto-fix is on, and the bar shows the open PR of the session that opened it. */
function autoFixApplies(c: CiFixCandidate): boolean {
  const { pr } = c;
  if (!c.autoFix || !c.workspace || !c.sessionId || !pr) return false;
  if (pr.status !== "open" && pr.status !== "draft") return false;
  const ref = parsePrUrl(pr.url);
  return !!(ref && c.linked.prs.some((l) => prRefKey(l) === prRefKey(ref))) || c.linked.branch === pr.head;
}

/** A comment left on the PR's code, or a review with a message, by someone else. */
export interface ReviewComment {
  id: string;
  author: string;
  /** When it was left (ms). */
  at: number;
  body: string;
  path?: string;
  line?: number;
}

/** What GitHub says about a PR beyond its checks. */
export interface PrFeedback {
  /** GitHub can't merge it: the branch conflicts with its base. */
  conflicts: boolean;
  base: string;
  /** The base's commit, so a conflict with a base that moved on asks again. */
  baseSha: string;
  /** Oldest first. The signed-in account's own (the agent's replies) are left out. */
  comments: ReviewComment[];
}

export type GhRun = (args: string[], cwd: string) => Promise<{ code: number | null; stdout: string } | null>;

interface GhUser { login?: string }
interface GhPull { mergeable?: boolean | null; mergeable_state?: string; base?: { ref?: string; sha?: string } }
interface GhComment { id?: number; user?: GhUser | null; created_at?: string; body?: string; path?: string; line?: number | null; original_line?: number | null }
interface GhReview { id?: number; user?: GhUser | null; submitted_at?: string; body?: string; state?: string }

const defaultGh: GhRun = (args, cwd) => gh(args, cwd);

/** The signed-in account per GitHub host: comments by it are the agent's own replies. */
const viewers = new Map<string, Promise<string>>();

async function ghJson<T>(run: GhRun, cwd: string, host: string, path: string): Promise<T | null> {
  const res = await run(["api", ...(host !== "github.com" ? ["--hostname", host] : []), path], cwd);
  if (!res || res.code !== 0) return null;
  try {
    return JSON.parse(res.stdout) as T;
  } catch {
    return null;
  }
}

function time(iso: string | undefined): number {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(at) ? 0 : at;
}

/** The PR's merge state and review comments, via `gh api`; null when GitHub couldn't be asked. */
export async function fetchPrFeedback(workspace: string, url: string, run: GhRun = defaultGh): Promise<PrFeedback | null> {
  const ref = parsePrUrl(url);
  if (!ref) return null;
  const api = `repos/${ref.repo}/pulls/${ref.number}`;
  let viewer = viewers.get(ref.host);
  if (!viewer) {
    viewer = ghJson<GhUser>(run, workspace, ref.host, "user").then((u) => u?.login ?? "");
    viewers.set(ref.host, viewer);
    // Not known (offline, signed out): asked again next time.
    void viewer.then((login) => { if (!login) viewers.delete(ref.host); });
  }
  const [pull, inline, reviews, me] = await Promise.all([
    ghJson<GhPull>(run, workspace, ref.host, api),
    ghJson<GhComment[]>(run, workspace, ref.host, `${api}/comments?per_page=100&sort=created&direction=desc`),
    ghJson<GhReview[]>(run, workspace, ref.host, `${api}/reviews?per_page=100`),
    viewer,
  ]);
  if (!pull) return null;
  const comments: ReviewComment[] = [];
  // Without knowing who the agent is, its own replies would wake it again: no comments then.
  if (me) {
    const mine = (u: GhUser | null | undefined) => (u?.login ?? "").toLowerCase() === me.toLowerCase();
    for (const c of Array.isArray(inline) ? inline : []) {
      const body = c.body?.trim();
      if (mine(c.user) || !body) continue;
      comments.push({ id: `c${c.id}`, author: c.user?.login ?? "", at: time(c.created_at), body, path: c.path, line: c.line ?? c.original_line ?? undefined });
    }
    for (const r of Array.isArray(reviews) ? reviews : []) {
      const body = r.body?.trim();
      if (mine(r.user) || !body || (r.state !== "CHANGES_REQUESTED" && r.state !== "COMMENTED")) continue;
      comments.push({ id: `r${r.id}`, author: r.user?.login ?? "", at: time(r.submitted_at), body });
    }
  }
  comments.sort((a, b) => a.at - b.at);
  return {
    // `mergeable` is null while GitHub is still working it out: not a conflict yet.
    conflicts: pull.mergeable === false && pull.mergeable_state === "dirty",
    base: pull.base?.ref ?? "",
    baseSha: pull.base?.sha ?? "",
    comments,
  };
}

/** The newest review comment each PR's agent was already told about (PR key → its time, ms). */
const REVIEW_SEEN_KEY = "nyxs.prAutoFixReviewSeen.v1";
let reviewSeenCache: Record<string, number> | null = null;
function readReviewSeen(): Record<string, number> {
  if (reviewSeenCache) return reviewSeenCache;
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey(REVIEW_SEEN_KEY)) || "{}") as unknown;
    reviewSeenCache = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
  } catch {
    reviewSeenCache = {};
  }
  return reviewSeenCache;
}

function noteReviewSeen(key: string, at: number): void {
  const entries = Object.entries({ ...readReviewSeen(), [key]: at })
    .sort((a, b) => b[1] - a[1])
    .slice(0, ASKED_MAX);
  reviewSeenCache = Object.fromEntries(entries);
  try {
    localStorage.setItem(accountKey(REVIEW_SEEN_KEY), JSON.stringify(reviewSeenCache));
  } catch {
    // Still remembered for this run.
  }
}

/** What to wake the agent for besides failed checks. */
export interface PrFeedbackAsk {
  number: number;
  /** The base branch it conflicts with, when it does and the agent wasn't told yet. */
  conflictWith: string | null;
  /** Comments newer than auto-fix being turned on and than the last ones told about. */
  comments: ReviewComment[];
}

/** GitHub is asked at most this often per PR: the bar polls every 15 s, and each look is three
 *  calls. */
const FEEDBACK_EVERY_MS = 60_000;
const lastLook = new Map<string, number>();

/** Looks at the PR's merge state and review comments when auto-fix applies (as for `ciFixKey`)
 *  and says what to wake the agent for, once each: a conflict once per head and base commit, a
 *  comment once. Null when there's nothing new. `branch` is the one auto-fix is kept under. */
export async function checkPrFeedback(
  c: CiFixCandidate,
  branch: string,
  opts: { now?: number; run?: GhRun } = {},
): Promise<PrFeedbackAsk | null> {
  const { pr, workspace } = c;
  if (!autoFixApplies(c) || !pr || !workspace) return null;
  const now = opts.now ?? Date.now();
  const prKey = `${workspace}\n${pr.number}`;
  if (now - (lastLook.get(prKey) ?? -Infinity) < FEEDBACK_EVERY_MS) return null;
  lastLook.set(prKey, now);
  const since = prAutoFixSince(workspace, branch);
  const f = await fetchPrFeedback(workspace, pr.url, opts.run);
  if (!f) return null;
  const conflictKey = `${prKey}\nconflict\n${pr.headSha}\n${f.baseSha}`;
  const conflictWith = f.conflicts && !ciFixAlreadyAsked(conflictKey) ? f.base || "main" : null;
  if (conflictWith) noteCiFixAsked(conflictKey, now);
  const seen = Math.max(since, readReviewSeen()[prKey] ?? 0);
  const comments = f.comments.filter((x) => x.at > seen);
  if (comments.length) noteReviewSeen(prKey, comments[comments.length - 1].at);
  return conflictWith || comments.length ? { number: pr.number, conflictWith, comments } : null;
}

const COMMENT_MAX = 10;
const COMMENT_CHARS = 600;

/** The message that wakes the agent. `conflict` and `review` are the locale's prompts; `{n}`,
 *  `{base}` and `{comments}` are filled in here. */
export function prFeedbackPrompt(ask: PrFeedbackAsk, texts: { conflict: string; review: string }): string {
  const n = String(ask.number);
  const parts: string[] = [];
  if (ask.conflictWith) parts.push(texts.conflict.replace(/\{n\}/g, n).replace(/\{base\}/g, ask.conflictWith));
  if (ask.comments.length) {
    const shown = ask.comments.slice(-COMMENT_MAX).map((x) => {
      const where = x.path ? ` ${x.path}${x.line ? `:${x.line}` : ""}` : "";
      const body = x.body.length > COMMENT_CHARS ? `${x.body.slice(0, COMMENT_CHARS)}…` : x.body;
      return `- @${x.author}${where}:\n${body.replace(/^/gm, "  > ")}`;
    });
    parts.push(texts.review.replace(/\{n\}/g, n).replace(/\{comments\}/g, () => shown.join("\n")));
  }
  return parts.join("\n\n");
}

/** The branch named in a turn's git context ("Branch: feat/x"). */
export const branchOfGitContext = (gitContext: string) => /^Branch: (\S+)/m.exec(gitContext)?.[1] ?? null;
