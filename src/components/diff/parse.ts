// ── Parsing ────────────────────────────────────────────────────────────────

export interface Row {
  type: "add" | "del" | "context";
  text: string;
  oldLn?: number;
  newLn?: number;
}

export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  rows: Row[];
}

export interface DiffFile {
  path: string;
  /** A renamed file's old path. */
  from?: string;
  added: number;
  removed: number;
  hunks: Hunk[];
  binary?: boolean;
  /** Listed by `--numstat` but cut from the patch output, which is size-capped. */
  missing?: boolean;
  /** A new file whose text is read when it's shown (`LaterBody`): which version of it this is. */
  later?: string;
}

/** Parses a normal `git diff` (3 lines of context). The unchanged lines between hunks are
 *  read from the file itself, only when someone unfolds them. */
export function parsePatch(raw: string): Map<string, Pick<DiffFile, "hunks" | "binary">> {
  const out = new Map<string, Pick<DiffFile, "hunks" | "binary">>();
  let cur: Pick<DiffFile, "hunks" | "binary"> | null = null;
  let hunk: Hunk | null = null;
  let oldLn = 0;
  let newLn = 0;
  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git")) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      cur = { hunks: [] };
      out.set(m ? m[2] : line.slice("diff --git ".length), cur);
      hunk = null;
      continue;
    }
    if (!cur) continue;
    if (!hunk && line.startsWith("Binary files")) { cur.binary = true; continue; }
    if (line.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      oldLn = m ? Number(m[1]) : 1;
      newLn = m ? Number(m[3]) : 1;
      hunk = {
        oldStart: oldLn,
        oldCount: m?.[2] !== undefined ? Number(m[2]) : 1,
        newStart: newLn,
        newCount: m?.[4] !== undefined ? Number(m[4]) : 1,
        rows: [],
      };
      cur.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    if (line.startsWith("+")) hunk.rows.push({ type: "add", text: line.slice(1), newLn: newLn++ });
    else if (line.startsWith("-")) hunk.rows.push({ type: "del", text: line.slice(1), oldLn: oldLn++ });
    else if (line.startsWith(" ")) hunk.rows.push({ type: "context", text: line.slice(1), oldLn: oldLn++, newLn: newLn++ });
  }
  return out;
}

/** The line Rust puts where it left out the middle of a long output (`CaptureBuf::text`):
 *  a git run returns its first and last 256 KB. */
const CUT_LINE = /\n… \[\d+ bytes de salida omitidos\] …\n/;

/** A git output cut in the middle: what came before and after the cut. Null when it is whole. */
export function splitCut(raw: string): { head: string; tail: string } | null {
  const m = CUT_LINE.exec(raw);
  return m ? { head: raw.slice(0, m.index), tail: raw.slice(m.index + m[0].length) } : null;
}

/** parsePatch of a patch that may have been cut: only the files whose patch came whole. The
 *  last one before the cut and the one the cut ends in are left out (their hunks are partial),
 *  as is every file in between. */
export function parseWholeFiles(raw: string): { patches: Map<string, Pick<DiffFile, "hunks" | "binary">>; cut: boolean } {
  const cut = splitCut(raw);
  if (!cut) return { patches: parsePatch(raw), cut: false };
  const patches = parsePatch(cut.head);
  const last = [...patches.keys()].pop();
  if (last !== undefined) patches.delete(last);
  // The tail's first lines belong to a file whose `diff --git` line was cut: parsePatch skips them.
  for (const [path, p] of parsePatch(cut.tail)) patches.set(path, p);
  return { patches, cut: true };
}

/** The one hunk of a file git doesn't track yet: all its lines, added. */
export function newFileHunks(text: string): Hunk[] {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  if (!lines.length) return [];
  const rows = lines.map((l, i): Row => ({ type: "add", text: l, newLn: i + 1 }));
  return [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: rows.length, rows }];
}

export interface NumstatEntry {
  path: string;
  /** A renamed file's old path. */
  from?: string;
  added: number;
  removed: number;
  binary: boolean;
}

/** `git diff --numstat` lines: "added\tremoved\tpath" ("-" for binary). Of an output cut in the
 *  middle (some ten thousand files), the line on each side of the cut may be partial: both go. */
export function parseNumstat(raw: string): NumstatEntry[] {
  const cut = splitCut(raw);
  const text = cut ? cut.head.slice(0, cut.head.lastIndexOf("\n") + 1) + (cut.tail.includes("\n") ? cut.tail.slice(cut.tail.indexOf("\n") + 1) : "") : raw;
  return text
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((p) => p.length >= 3)
    .map(([a, r, ...rest]) => {
      // Renames print "dir/{old => new}/file" or "old => new"; the file to show is the new one.
      const name = rest.join("\t");
      const tidy = (p: string) => p.replace(/\/{2,}/g, "/");
      const brace = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(name);
      const arrow = name.indexOf(" => ");
      const [from, path] = brace
        ? [tidy(brace[1] + brace[2] + brace[4]), tidy(brace[1] + brace[3] + brace[4])]
        : arrow >= 0
          ? [name.slice(0, arrow), name.slice(name.lastIndexOf(" => ") + 4)]
          : [undefined, name];
      return { path, ...(from !== undefined ? { from } : {}), added: Number(a) || 0, removed: Number(r) || 0, binary: a === "-" };
    });
}

const byName = new Intl.Collator(undefined, { sensitivity: "base" });

/** Folders before files at every level, then by name — the order the tree shows. */
export function comparePaths(a: string, b: string): number {
  const pa = a.split("/");
  const pb = b.split("/");
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    if (pa[i] === pb[i]) continue;
    const aDir = i < pa.length - 1;
    const bDir = i < pb.length - 1;
    if (aDir !== bDir) return aDir ? -1 : 1;
    return byName.compare(pa[i], pb[i]);
  }
  return pa.length - pb.length;
}

function sameHunks(a: Hunk[], b: Hunk[]): boolean {
  return a.length === b.length && a.every((h, i) => {
    const o = b[i];
    return h.oldStart === o.oldStart && h.oldCount === o.oldCount && h.newStart === o.newStart && h.newCount === o.newCount
      && h.rows.length === o.rows.length
      && h.rows.every((r, j) => {
        const s = o.rows[j];
        return r.type === s.type && r.oldLn === s.oldLn && r.newLn === s.newLn && r.text === s.text;
      });
  });
}

/** `next`, with each file that didn't change taken from `prev`: a refresh (every edit the agent
 *  makes) then re-renders only the files that changed, not every line of the diff. */
export function reuseUnchanged(prev: DiffFile[], next: DiffFile[]): DiffFile[] {
  if (!prev.length) return next;
  const byPath = new Map(prev.map((f) => [f.path, f]));
  let same = prev.length === next.length;
  const out = next.map((f, i) => {
    const old = byPath.get(f.path);
    const keep = !!old && old.from === f.from && old.added === f.added && old.removed === f.removed && old.binary === f.binary && old.missing === f.missing && old.later === f.later
      && sameHunks(old.hunks, f.hunks);
    if (!keep || prev[i] !== old) same = false;
    return keep ? old : f;
  });
  return same ? prev : out;
}

/** About how tall a file's diff is, before it's drawn. */
export function bodyHeight(file: DiffFile): number {
  const rows = file.later === undefined ? file.hunks.reduce((n, h) => n + h.rows.length, 0) : file.added;
  return rows * 20 + (file.hunks.length + 1) * 24 + 8;
}
