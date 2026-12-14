import { runGit } from "@/lib/gitErrors";
import { DIFF_FLAGS, EMPTY_TREE, resolveDiffBase, type DiffMode } from "@/lib/gitBase";
import { MAX_NEW_FILES, newFileLines } from "@/lib/gitNewFiles";
import { isRemotePath } from "@/lib/remote";

// What the Git bar shows of a folder. It is read every time a file of the project changes and
// every few seconds, and each git run is a process (about 30 ms on Windows).

export interface GitState {
  branch: string;
  defaultBranch: string | null;
  added: number;
  removed: number;
  dirty: boolean;
  /** Commits on HEAD that the default branch doesn't have. */
  ahead: number;
  /** The commit origin has for the branch ("" when it was never pushed): a push changes it. */
  pushed: string;
}

const git = (cwd: string, args: string[]) => runGit(cwd, ["--no-optional-locks", ...args], 15_000);

/** "3 files changed, 10 insertions(+), 2 deletions(-)": the sums of `--numstat`, which in a diff
 *  of ten thousand files is longer than what a git run returns. Empty when nothing changed. */
export function parseShortstat(raw: string): { added: number; removed: number } {
  const n = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(raw)?.[1]) || 0;
  return { added: n("insertion"), removed: n("deletion") };
}

/** The branch and what it changes, in the folder's diff mode (see gitBase): against the
 *  merge-base with the default branch, so uncommitted edits, the branch's commits and new files
 *  all count, or only what isn't committed. The changes panel counts the same way. */
export async function loadGitState(cwd: string, mode: DiffMode): Promise<GitState | null> {
  if (isRemotePath(cwd)) return readStepByStep(cwd, mode);
  const refs = await readRefs(cwd);
  if (refs === "no-repo") return null;
  if (!refs) return readStepByStep(cwd, mode);
  const { branch, head, base, pushed } = refs;
  if (!head) {
    return countChanges(cwd, { branch, defaultBranch: null, diffBase: EMPTY_TREE, pending: anyFile(cwd), ahead: 0, pushed: "" });
  }

  const onBase = !!base && base.commit === head;
  const remote = !!base?.name.startsWith("origin/");
  const [mergeBase, ahead] = !base
    ? ["", 0]
    : onBase
      ? [head, 0]
      : await Promise.all([
          mode === "branch" ? aboutCommits(cwd, ["merge-base", base.commit, head]) : "",
          remote ? aboutCommits(cwd, ["rev-list", "--count", `${base.commit}..${head}`]).then((n) => Number(n) || 0) : 0,
        ]);
  const diffBase = mode === "branch" && mergeBase ? mergeBase : "HEAD";
  const againstHead = diffBase === "HEAD" || diffBase === head;
  return countChanges(cwd, {
    branch,
    defaultBranch: base?.name ?? null,
    diffBase,
    // Every change there is against HEAD is already in the count: asking again is another diff.
    pending: againstHead ? null : pendingEdits(cwd),
    ahead,
    pushed,
  });
}

interface Refs {
  /** "HEAD" when it's on no branch, as `rev-parse --abbrev-ref` says it. */
  branch: string;
  /** The commit of HEAD, "" when there is none yet. */
  head: string;
  /** The default branch, as `defaultBaseRef` finds it. */
  base: { name: string; commit: string } | null;
  pushed: string;
}

const BASE_NAMES = ["origin/main", "origin/master", "main", "master"];
/** The places git looks a short name up in, in its order. */
const named = (name: string) => ["refs/", "refs/tags/", "refs/heads/", "refs/remotes/"].map((dir) => dir + name);
const ORIGIN_HEAD = "refs/remotes/origin/HEAD";

/** The branch each folder was on, and where it was pushed: the refs to ask for next time. Only
 *  a guess that saves git runs; what git answers is what counts. */
const lastRefs = new Map<string, { head: string; pushed: string[] }>();

/** The branch, the default branch and what was pushed, in one git run when the folder is on the
 *  same branch as last time. Null when this way can't tell. */
async function readRefs(cwd: string): Promise<Refs | null | "no-repo"> {
  const last = lastRefs.get(cwd);
  const guesses = [...(last?.pushed ?? [])];
  let list = await listRefs(cwd, last ? [last.head, ...guesses] : []);
  let onBranch = "";
  if (typeof list !== "string" && !list.current) {
    // Asked by name and not from a list of them all, which takes git a second with thousands.
    const sym = await git(cwd, ["symbolic-ref", "--quiet", "HEAD"]);
    onBranch = sym.code === 0 ? sym.stdout.trim() : "";
    if (onBranch && !onBranch.startsWith("refs/heads/")) return null;
    if (onBranch && onBranch !== last?.head) {
      guesses.push(`refs/remotes/origin/${onBranch.slice("refs/heads/".length)}`);
      list = await listRefs(cwd, [onBranch, ...guesses]);
    }
  }
  if (typeof list === "string") return list === "no-repo" ? list : null;
  const { commits, originHead } = list;
  if (!list.current && onBranch) {
    // A branch without commits.
    lastRefs.set(cwd, { head: onBranch, pushed: [] });
    return { branch: onBranch.slice("refs/heads/".length), head: "", base: null, pushed: "" };
  }
  const current = list.current ?? { ref: "HEAD", branch: "HEAD", push: "" };
  const { branch, push } = current;
  const head = commits.get(current.ref) ?? (await commitOf(cwd, "HEAD"));
  if (!head) return null;

  // Missing from the list, origin/HEAD may still name a branch that is gone.
  if (!commits.has(ORIGIN_HEAD)) {
    const sym = await git(cwd, ["symbolic-ref", "--short", ORIGIN_HEAD]);
    if (sym.code === 0 && sym.stdout.trim()) return null;
  }
  const known = (name: string) => named(name).map((ref) => commits.get(ref)).find(Boolean);
  const name = originHead ?? BASE_NAMES.find(known) ?? null;
  const base = name === null ? null : { name, commit: originHead ? commits.get(ORIGIN_HEAD)! : known(name)! };

  // What the branch's remote has, wherever it pushes to: `push` follows a branch pushed under
  // another name or to a fork; origin/<branch> covers a push that set no upstream.
  const places = [push, `refs/remotes/origin/${branch}`].filter(Boolean);
  lastRefs.set(cwd, { head: current.ref, pushed: places });
  let pushed = "";
  for (const ref of places) {
    const asked = guesses.includes(ref) || commits.has(ref);
    pushed = asked ? commits.get(ref) ?? "" : await commitOf(cwd, ref);
    if (pushed) break;
  }
  return { branch, head, base, pushed };
}

interface RefList {
  commits: Map<string, string>;
  current: { ref: string; branch: string; push: string } | null;
  originHead: string | null;
}

/** The default branch's refs and `more`, the ones that exist: their commits, and which of them
 *  HEAD is on. `originHead` is the branch origin/HEAD points to. */
async function listRefs(cwd: string, more: string[]): Promise<RefList | "no-repo" | "failed"> {
  const list = await git(cwd, [
    "for-each-ref",
    "--format=%(HEAD)%00%(refname)%00%(refname:short)%00%(objectname)%00%(symref)%00%(symref:short)%00%(push)",
    ORIGIN_HEAD,
    ...BASE_NAMES.flatMap(named),
    ...more,
  ]);
  if (list.code !== 0) return /not a git repository/i.test(list.stderr) ? "no-repo" : "failed";
  const commits = new Map<string, string>();
  let current: RefList["current"] = null;
  let originHead: string | null = null;
  for (const line of list.stdout.split("\n")) {
    const [star, ref, short, commit, symref, symrefShort, push] = line.split("\0");
    if (!commit) continue;
    commits.set(ref, commit);
    if (star === "*") current = { ref, branch: short, push: push ?? "" };
    if (ref === ORIGIN_HEAD && symref) originHead = symrefShort;
  }
  return { commits, current, originHead };
}

const commitOf = async (cwd: string, ref: string) => {
  const r = await git(cwd, ["rev-parse", "--verify", "--quiet", ref]);
  return r.code === 0 ? r.stdout.trim() : "";
};

/** Answers about two commits given by their hashes. They can't change: a commit, a fetch, a
 *  rebase or another branch is another hash, and another question. The time limit is for the one
 *  thing that isn't in a hash, a shallow clone being given the rest of its history. */
const ANSWER_TTL_MS = 60_000;
const answers = new Map<string, { at: number; args: string; answer: string }>();
async function aboutCommits(cwd: string, args: string[]): Promise<string> {
  // One kept per folder and question, the last one.
  const key = `${cwd}\n${args[0]}`;
  const asked = args.join(" ");
  const hit = answers.get(key);
  if (hit && hit.args === asked && Date.now() - hit.at < ANSWER_TTL_MS) return hit.answer;
  const r = await git(cwd, args);
  const answer = r.code === 0 ? r.stdout.trim() : "";
  if (answer) answers.set(key, { at: Date.now(), args: asked, answer });
  return answer;
}

/** Pending edits by content, not `git status`: that one also lists files that were only touched
 *  or only had their line endings converted, and the bar would offer a PR for nothing. */
const pendingEdits = (cwd: string) => git(cwd, ["diff", "--quiet", "--ignore-cr-at-eol", "HEAD"]).then((r) => r.code === 1);

/** Whether there is anything to commit for the first time. */
const anyFile = (cwd: string) => git(cwd, ["status", "--porcelain"]).then((r) => r.code === 0 && r.stdout.trim() !== "");

async function countChanges(
  cwd: string,
  known: {
    branch: string;
    defaultBranch: string | null;
    diffBase: string;
    /** Null when the changes counted are the pending ones. */
    pending: Promise<boolean> | null;
    ahead: number | Promise<number>;
    pushed: string | Promise<string>;
  },
): Promise<GitState> {
  const [stat, pending, untracked, ahead, pushed] = await Promise.all([
    git(cwd, ["diff", "--shortstat", ...DIFF_FLAGS, known.diffBase]),
    known.pending,
    git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]),
    known.ahead,
    known.pushed,
  ]);
  const totals = parseShortstat(stat.stdout);
  const newFiles = untracked.code === 0 ? untracked.stdout.split("\0").filter(Boolean) : [];
  totals.added += await newFileLines(cwd, newFiles.slice(0, MAX_NEW_FILES)).catch(() => 0);
  return {
    branch: known.branch,
    defaultBranch: known.defaultBranch?.replace(/^origin\//, "") ?? null,
    added: totals.added,
    removed: totals.removed,
    dirty: newFiles.length > 0 || (pending ?? (stat.code === 0 && stat.stdout.trim() !== "")),
    ahead,
    pushed,
  };
}

/** The same, one question per git run: in a remote folder, and where `readRefs` can't tell. */
export async function readStepByStep(cwd: string, mode: DiffMode): Promise<GitState | null> {
  const head = await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  let branch = head.stdout.trim();
  const hasHead = head.code === 0;
  if (!hasHead) {
    const sym = await git(cwd, ["symbolic-ref", "--short", "HEAD"]);
    if (sym.code !== 0) return null;
    branch = sym.stdout.trim();
  }
  const { base: diffBase, baseRef } = await resolveDiffBase(cwd, mode, hasHead);
  return countChanges(cwd, {
    branch,
    defaultBranch: baseRef,
    diffBase,
    pending: hasHead ? pendingEdits(cwd) : anyFile(cwd),
    // A PR needs a remote: commits ahead of a local main (a repo without origin) don't offer one.
    ahead: baseRef?.startsWith("origin/")
      ? git(cwd, ["rev-list", "--count", `${baseRef}..HEAD`]).then((r) => (r.code === 0 ? Number(r.stdout.trim()) || 0 : 0))
      : 0,
    pushed: hasHead ? commitOf(cwd, "@{push}").then((c) => c || commitOf(cwd, `refs/remotes/origin/${branch}`)) : "",
  });
}
