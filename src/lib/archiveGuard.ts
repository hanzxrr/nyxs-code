import { runGit } from "@/lib/gitErrors";
import { sessionTrackedFiles } from "@/lib/sessionStorage";

/** `git status --porcelain=v1 -z`: "XY path\0", plus the old path after a rename or copy. */
export function parsePorcelainZ(out: string): string[] {
  return porcelainEntries(out).map((e) => e.path);
}

/** Each changed path of `git status --porcelain=v1 -z` and whether the change deletes it. */
function porcelainEntries(out: string): { path: string; deleted: boolean }[] {
  const parts = out.split("\0");
  const entries: { path: string; deleted: boolean }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    entries.push({ path: entry.slice(3), deleted: entry[0] === "D" || entry[1] === "D" });
    if (entry[0] === "R" || entry[0] === "C") i++;
  }
  return entries;
}

/** `git ls-tree -r -z <ref> -- …`: "mode type hash\tpath\0" → path → blob hash. */
export function parseLsTreeZ(out: string): Map<string, string> {
  const blobs = new Map<string, string>();
  for (const line of out.split("\0")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const [, type, hash] = line.slice(0, tab).split(" ");
    if (type === "blob" && hash) blobs.set(line.slice(tab + 1), hash);
  }
  return blobs;
}

/** The remote branches work is pushed to: the branch's upstream and the remote's default branch. */
async function pushedRefs(root: string): Promise<string[]> {
  const ask = async (args: string[]) => {
    const res = await runGit(root, args).catch(() => null);
    return res && res.code === 0 ? res.stdout.trim() : "";
  };
  const refs = new Set<string>();
  const upstream = await ask(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (upstream) refs.add(upstream);
  const head = await ask(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]);
  if (head) refs.add(head);
  else for (const ref of ["origin/main", "origin/master"]) if (await ask(["rev-parse", "--verify", "-q", ref])) refs.add(ref);
  return [...refs];
}

/**
 * The changed files whose content isn't on a remote branch yet. A file left modified in this
 * folder after the same change reached the remote some other way (a PR made from another folder
 * or worktree, then merged) has nothing left to push: warning about it contradicted the agent,
 * which had checked that everything was up. Paths are relative to the repo root, as porcelain
 * gives them. On any doubt the file counts as not pushed.
 */
async function notPushed(cwd: string, entries: { path: string; deleted: boolean }[]): Promise<string[]> {
  const paths = entries.map((e) => e.path);
  if (!entries.length) return paths;
  const top = await runGit(cwd, ["rev-parse", "--show-toplevel"]).catch(() => null);
  const root = top && top.code === 0 ? top.stdout.trim() : "";
  if (!root) return paths;
  const refs = await pushedRefs(root);
  if (!refs.length) return paths;
  const present = entries.filter((e) => !e.deleted).map((e) => e.path);
  const local = new Map<string, string>();
  for (let i = 0; i < present.length; i += 100) {
    const chunk = present.slice(i, i + 100);
    const res = await runGit(root, ["hash-object", "--", ...chunk]).catch(() => null);
    if (!res || res.code !== 0) return paths;
    const hashes = res.stdout.split(/\r?\n/).filter(Boolean);
    if (hashes.length !== chunk.length) return paths;
    chunk.forEach((p, j) => local.set(p, hashes[j]));
  }
  let left = entries;
  for (const ref of refs) {
    const remote = new Map<string, string>();
    for (let i = 0; i < left.length; i += 100) {
      const res = await runGit(root, ["ls-tree", "-r", "-z", ref, "--", ...left.slice(i, i + 100).map((e) => e.path)]).catch(() => null);
      if (!res || res.code !== 0) return left.map((e) => e.path);
      for (const [p, h] of parseLsTreeZ(res.stdout)) remote.set(p, h);
    }
    left = left.filter((e) => (e.deleted ? remote.has(e.path) : remote.get(e.path) !== local.get(e.path)));
    if (!left.length) break;
  }
  return left.map((e) => e.path);
}

/** The first few files, for a warning that names them. */
export function shortFileList(files: string[]): string {
  return files.slice(0, 5).join(", ") + (files.length > 5 ? ", …" : "");
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** A session's own worktree is all its work: any uncommitted change there counts. */
export async function uncommittedWorktreeFiles(worktreePath: string): Promise<string[]> {
  const res = await runGit(worktreePath, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).catch(() => null);
  return res && res.code === 0 ? notPushed(worktreePath, porcelainEntries(res.stdout)) : [];
}

/** The files this session edited that still have changes git hasn't committed, relative to the
 *  repo, to warn before archiving a session with uncommitted work. In
 *  Nyxs a session shares the project folder, so only its own files count, not the whole tree.
 *  Nothing when the folder isn't a git repo or git can't be asked. */
export async function uncommittedSessionFiles(workspace: string, sessionId: string, known: string[] = []): Promise<string[]> {
  const root = norm(workspace);
  const files = [...new Set([...known, ...(await sessionTrackedFiles(workspace, sessionId))])]
    // git refuses the whole command for a path outside the repository.
    .filter((f) => norm(f).startsWith(`${root}/`));
  if (!files.length) return [];
  const dirty = new Map<string, { path: string; deleted: boolean }>();
  for (let i = 0; i < files.length; i += 100) {
    const res = await runGit(workspace, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...files.slice(i, i + 100)]).catch(() => null);
    if (!res || res.code !== 0) return [];
    for (const e of porcelainEntries(res.stdout)) dirty.set(e.path, e);
  }
  return notPushed(workspace, [...dirty.values()]);
}
