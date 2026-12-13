import { invoke } from "@/lib/ipc";
import { PLAIN_PATHS } from "@/lib/gitBase";
import { runGit } from "@/lib/gitErrors";
import { isRemotePath } from "@/lib/remote";

/** How many of the files git doesn't track yet are read; the Git bar and the Changes view read the
 *  same ones, so they count the same. */
export const MAX_NEW_FILES = 50;

export interface NewFile {
  lines: number;
  binary: boolean;
  /** Missing for a binary file, or one too long to show. */
  text?: string;
}

/** A remote folder's files are only at hand for its own git, which takes one per run. */
function gitPerFile(workspace: string, paths: string[], flags: string[]): Promise<(string | null)[]> {
  return Promise.all(
    paths.map((p) =>
      runGit(workspace, ["--no-optional-locks", ...PLAIN_PATHS, "diff", "--no-index", ...flags, "--", "/dev/null", p]).then(
        (r) => r.stdout,
        () => null,
      ),
    ),
  );
}

/** A new file's `git diff` (one hunk, all of it added) as the file itself. */
function fromPatch(patch: string | null): NewFile | null {
  if (!patch) return null;
  const lines = patch.split("\n");
  const start = lines.findIndex((l) => l.startsWith("@@"));
  if (start === -1) return { lines: 0, binary: lines.some((l) => l.startsWith("Binary files")), text: "" };
  const added = lines.slice(start + 1).filter((l) => l.startsWith("+"));
  return { lines: added.length, binary: false, text: added.map((l) => `${l.slice(1)}\n`).join("") };
}

/** The files git doesn't track yet (`paths`, relative to the folder), each with its text; null
 *  for one that can't be read. On this PC they are read without git, which would take a process
 *  per file. */
export async function readNewFiles(workspace: string, paths: string[]): Promise<(NewFile | null)[]> {
  if (!paths.length) return [];
  if (isRemotePath(workspace)) return (await gitPerFile(workspace, paths, [])).map(fromPatch);
  return invoke<(NewFile | null)[]>("agent_new_files", { workspace, paths, withText: true });
}

/** How many lines those files have altogether. */
export async function newFileLines(workspace: string, paths: string[]): Promise<number> {
  if (!paths.length) return 0;
  const counts = isRemotePath(workspace)
    ? (await gitPerFile(workspace, paths, ["--numstat"])).map((s) => Number(s?.split("\t")[0]) || 0)
    : (await invoke<(NewFile | null)[]>("agent_new_files", { workspace, paths, withText: false })).map((f) => f?.lines ?? 0);
  return counts.reduce((a, b) => a + b, 0);
}
