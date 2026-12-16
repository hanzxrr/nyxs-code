// The line diffs the app draws (tool chips, reviewing changes, the rewind preview).
//
// The same algorithm as the `diff` package's `diffLines`, with the same choices where several
// diffs are equally short, so a change looks the same whichever of the two found it and the keys
// of a review's blocks hold. That one keeps an object per step and compares whole lines: a file
// rewritten from top to bottom held the window for hundreds of milliseconds. Here each line is a
// number and each step one bit. `lineDiff.test.ts` checks one against the other.

export interface LineChange {
  type: "add" | "del" | "context";
  /** The lines, each with its line ending (the last one may have none). */
  lines: string[];
}

/** The text's lines, each with its `\n` or `\r\n`. A `\r` alone doesn't end a line. */
export function splitLines(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start)) {
    out.push(text.slice(start, end + 1));
    start = end + 1;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

/** A diagonal no path is on. (-1 is a real position: before the first line.) */
const NONE = -2;

/** The most steps (lines added or removed) one search goes. Diffs up to this long are the
 *  shortest, as the `diff` package finds them; past it the search goes on from the furthest point
 *  it reached, so a file rewritten from top to bottom costs time in proportion to its length
 *  rather than to its square (11,000 lines took over a second on the window's thread). */
export const MAX_DIFF_STEPS = 1000;
/** The most diagonals all the searches of one diff look at, about 50 ms. Past it the rest of
 *  the texts is one removal and one addition, with the lines they end with in common. */
export const MAX_DIFF_WORK = 6_000_000;

interface Path {
  /** Whether each step adds a line of `b` (1) or removes one of `a` (0). What both have in
   *  common between steps isn't in it. */
  steps: Uint8Array;
  /** Whether it goes to the end of both texts; when not, it ends at the furthest point
   *  `maxSteps` steps reach. */
  done: boolean;
  /** How many diagonals it looked at. */
  work: number;
}

/** The shortest path from `a` to `b` (Myers, forward), or its first `maxSteps` steps. */
function shortestPath(a: Int32Array, b: Int32Array, maxSteps: number): Path {
  const oldLen = a.length;
  const newLen = b.length;
  const most = oldLen + newLen;
  // How far each diagonal's path got in `a`; diagonal 0 is at `mid`.
  const mid = most + 1;
  const reach = new Int32Array(2 * most + 3).fill(NONE);
  let start = 0;
  while (start < oldLen && start < newLen && a[start] === b[start]) start++;
  if (start === oldLen && start === newLen) return { steps: new Uint8Array(0), done: true, work: 0 };
  reach[mid] = start - 1;

  // One bit per step and diagonal, so that the path can be walked back. Step s goes over s + 1
  // diagonals at most, and its bits start at byte rows[s].
  const rows: number[] = [0];
  let added = new Uint8Array(1024);
  let used = 0;
  let min = -most;
  let max = most;
  let work = 0;
  const last = Math.min(most, maxSteps);
  // The furthest point of the last step, when the search stops there.
  let bestDiagonal = 0;
  let bestReach = -1;
  for (let step = 1; step <= last; step++) {
    const row = used;
    rows.push(row);
    used += (step >> 3) + 1;
    if (used > added.length) {
      const bigger = new Uint8Array(Math.max(used, added.length * 2));
      bigger.set(added);
      added = bigger;
    }
    for (let d = Math.max(min, -step); d <= max && d <= step; d += 2) {
      work++;
      const at = mid + d;
      const fromRemove = reach[at - 1];
      const fromAdd = reach[at + 1];
      const canAdd = fromAdd !== NONE && fromAdd >= d && fromAdd - d < newLen;
      const canRemove = fromRemove !== NONE && fromRemove + 1 < oldLen;
      reach[at - 1] = NONE;
      if (!canAdd && !canRemove) {
        reach[at] = NONE;
        continue;
      }
      let o: number;
      if (!canRemove || (canAdd && fromRemove < fromAdd)) {
        o = fromAdd + 1;
        const i = (d + step) >> 1;
        added[row + (i >> 3)] |= 1 << (i & 7);
      } else {
        o = fromRemove + 2;
      }
      let n = o - d;
      while (o < oldLen && n < newLen && a[o] === b[n]) {
        o++;
        n++;
      }
      if (o >= oldLen && n >= newLen) return { steps: walkBack(added, rows, step, d), done: true, work };
      reach[at] = o - 1;
      // The furthest along both texts; between two as far, the one that removed more first.
      if (step === last && (2 * o - d > bestReach || (2 * o - d === bestReach && d > bestDiagonal))) {
        bestReach = 2 * o - d;
        bestDiagonal = d;
      }
      // Past an edge of either text there is nothing more to find on that side.
      if (o >= oldLen && d - 1 < max) max = d - 1;
      if (n >= newLen && d + 1 > min) min = d + 1;
    }
  }
  if (last === most) throw new Error("No path between the two texts");
  return { steps: walkBack(added, rows, last, bestDiagonal), done: false, work };
}

function walkBack(added: Uint8Array, rows: number[], steps: number, diagonal: number): Uint8Array {
  const path = new Uint8Array(steps);
  let d = diagonal;
  for (let step = steps; step > 0; step--) {
    const i = (d + step) >> 1;
    const add = (added[rows[step] + (i >> 3)] >> (i & 7)) & 1;
    path[step - 1] = add;
    d += add ? 1 : -1;
  }
  return path;
}

/** What turns `oldText` into `newText`, line by line and in order. The shortest such diff up to
 *  `MAX_DIFF_STEPS` changed lines; a longer one may change a few lines more than it must. */
export function diffLines(oldText: string, newText: string): LineChange[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ids = new Map<string, number>();
  const idsOf = (lines: string[]) => {
    const out = new Int32Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      let id = ids.get(lines[i]);
      if (id === undefined) ids.set(lines[i], (id = ids.size));
      out[i] = id;
    }
    return out;
  };
  const a = idsOf(oldLines);
  const b = idsOf(newLines);

  const changes: LineChange[] = [];
  const push = (type: LineChange["type"], line: string) => {
    const last = changes[changes.length - 1];
    if (last?.type === type) last.lines.push(line);
    else changes.push({ type, lines: [line] });
  };
  let o = 0;
  let n = 0;
  // Where the search ends; past a long one, before the lines both texts end with.
  let oldEnd = a.length;
  let newEnd = b.length;
  const common = () => {
    while (o < oldEnd && n < newEnd && a[o] === b[n]) {
      push("context", newLines[n++]);
      o++;
    }
  };
  common();
  let work = 0;
  while (o < oldEnd || n < newEnd) {
    if (work >= MAX_DIFF_WORK) {
      while (o < oldEnd) push("del", oldLines[o++]);
      while (n < newEnd) push("add", newLines[n++]);
      break;
    }
    const path = shortestPath(a.subarray(o, oldEnd), b.subarray(n, newEnd), MAX_DIFF_STEPS);
    work += path.work;
    for (const add of path.steps) {
      if (add) push("add", newLines[n++]);
      else push("del", oldLines[o++]);
      common();
    }
    if (path.done) break;
    // The searches from here on would remove what both texts end with before adding it back.
    while (o < oldEnd && n < newEnd && a[oldEnd - 1] === b[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
  }
  while (n < b.length) push("context", newLines[n++]);
  return changes;
}

export interface PatchHunk {
  oldStart: number;
  newStart: number;
  /** Each line with its mark ("+", "-" or " ") and without its ending. */
  lines: string[];
}

/** The changes with `context` unchanged lines around them, as the `diff` package's
 *  `structuredPatch` groups them. */
export function patchHunks(changes: LineChange[], context: number): PatchHunk[] {
  const hunks: PatchHunk[] = [];
  let hunk: PatchHunk | null = null;
  let oldLine = 1;
  let newLine = 1;
  const put = (mark: string, lines: string[]) => {
    for (const line of lines) {
      if (line.endsWith("\n")) hunk!.lines.push(mark + line.slice(0, -1));
      else hunk!.lines.push(mark + line, "\\ No newline at end of file");
    }
  };
  changes.forEach(({ type, lines }, i) => {
    if (type !== "context") {
      if (!hunk) {
        const before = context > 0 ? (changes[i - 1]?.lines ?? []).slice(-context) : [];
        hunk = { oldStart: oldLine - before.length, newStart: newLine - before.length, lines: [] };
        hunks.push(hunk);
        put(" ", before);
      }
      put(type === "add" ? "+" : "-", lines);
    } else if (hunk) {
      const joins = lines.length <= context * 2 && i < changes.length - 1;
      put(" ", joins ? lines : lines.slice(0, context));
      if (!joins) hunk = null;
    }
    if (type !== "add") oldLine += lines.length;
    if (type !== "del") newLine += lines.length;
  });
  return hunks;
}
