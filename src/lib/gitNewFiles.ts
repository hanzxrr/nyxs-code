import { invoke } from "@/lib/ipc";
import { PLAIN_PATHS } from "@/lib/gitBase";
import { runGit } from "@/lib/gitErrors";
import { isRemotePath } from "@/lib/remote";

/** How many of the files git doesn't track yet come with their text at once. On this PC the rest
 *  are counted, and read when they're shown (`readNewFileText`); in a remote folder, where each
 *  one is a git run, only these are read at all. */
export const NEW_FILES_WITH_TEXT = 50;

export interface NewFile {
  lines: number;
  binary: boolean;
  /** Too long to show. */
  long?: boolean;
  /** What tells one version of the file from another. */
  stamp?: string;
  /** Missing for a binary or long file, and for one that is read later. */
  text?: string;
}

/** Reading thousands of files for the first time goes in stretches of some seconds. Past these the
 *  count is what there is, and the next refresh goes on from there. */
const MAX_STRETCHES = 5;
async function untilDone<T extends { more: boolean }>(read: () => Promise<T>): Promise<T> {
  let got = await read();
  for (let i = 1; got.more && i < MAX_STRETCHES; i++) got = await read();
  return got;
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

/** The files git doesn't track yet (`paths`, relative to the folder), all of them; null for one that
 *  can't be read. On this PC they are read without git, which would take a process per file. */
export async function readNewFiles(workspace: string, paths: string[]): Promise<(NewFile | null)[]> {
  if (!paths.length) return [];
  if (isRemotePath(workspace)) return (await gitPerFile(workspace, paths.slice(0, NEW_FILES_WITH_TEXT), [])).map(fromPatch);
  return (await untilDone(() => invoke<{ files: (NewFile | null)[]; more: boolean }>("agent_new_files", { workspace, paths, texts: NEW_FILES_WITH_TEXT }))).files;
}

/** The text of one of them; null when it's gone, binary or too long to show. */
export const readNewFileText = (workspace: string, path: string): Promise<string | null> =>
  invoke<string | null>("agent_new_file_text", { workspace, path });

/** The git run that lists them, NUL after each. */
export const LIST_NEW = ["--no-optional-locks", "ls-files", "--others", "--exclude-standard", "-z"];

/** How many new files the folder has, and their lines altogether: what `readNewFiles` gives of
 *  them, for the Git bar. */
export async function countNewFiles(workspace: string, timeoutMs: number): Promise<{ files: number; lines: number }> {
  if (!isRemotePath(workspace)) return untilDone(() => invoke<{ files: number; lines: number; more: boolean }>("agent_new_lines", { workspace, args: LIST_NEW, timeoutMs }));
  const list = await runGit(workspace, LIST_NEW, timeoutMs);
  const paths = list.code === 0 ? list.stdout.split("\0").filter(Boolean) : [];
  const counts = await gitPerFile(workspace, paths.slice(0, NEW_FILES_WITH_TEXT), ["--numstat"]);
  return { files: paths.length, lines: counts.reduce((n, s) => n + (Number(s?.split("\t")[0]) || 0), 0) };
}
