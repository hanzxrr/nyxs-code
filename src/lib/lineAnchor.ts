// Where a line of a text is after the text changed, for what is pinned to it (a comment on the
// Changes view). Unlike a diff, which may pair a `}` with any other `}` as long as the result is
// short, this answers only when it's the same line: one that can't be told from another is lost.

/** A text's lines; `undefined` where one isn't known (the stretches a diff leaves out). */
export type KnownLines = readonly (string | undefined)[];

/** A line with a word or a number in it says where it is; a brace or a blank line doesn't. */
const tells = (line: string) => /[\p{L}\p{N}]/u.test(line);

/** How far the lines around two places are looked at. */
const REACH = 500;

/** The index in `now` of the line at `at` in `before`, or null when it was edited or deleted, or
 *  when which one it is can't be told. Only the space around a line may be different. */
export function findLine(before: KnownLines, at: number, now: KnownLines): number | null {
  const a = before.map((l) => l?.trim());
  const b = now.map((l) => l?.trim());
  const line = a[at];
  if (line === undefined) return null;
  // Nothing known to have changed.
  const shared = Math.min(a.length, b.length);
  let same = b[at] === line;
  for (let i = 0; same && i < shared; i++) same = a[i] === undefined || b[i] === undefined || a[i] === b[i];
  if (same) return at;

  /** How many telling lines two places have in common right above and right below; the start of
   *  both texts is as good as two. */
  const around = (i: number, j: number): [above: number, below: number] => {
    const count = (step: number) => {
      let n = 0;
      for (let k = step; Math.abs(k) <= REACH; k += step) {
        if (i + k < 0 && j + k < 0) return n + 2;
        const l = a[i + k];
        if (l === undefined || l !== b[j + k]) break;
        if (tells(l)) n++;
      }
      return n;
    };
    return [count(-1), count(1)];
  };
  // What comes before decides first: of two braces, the one that closes the same block is ours,
  // not the one the rest of the file follows.
  const compare = (x: [number, number], y: [number, number]) => x[0] - y[0] || x[1] - y[1];
  const places = (lines: (string | undefined)[]) => lines.flatMap((l, i) => (l === line ? [i] : []));
  const twins = places(a).filter((i) => i !== at);
  const candidates = places(b);

  const [best, second] = candidates
    .map((j) => ({ j, like: around(at, j) }))
    // What follows isn't enough: a new block in the place of ours is followed by the same.
    .filter(({ like: [above, below] }) => above > 0 && (tells(line) || above + below > 1))
    // One that looks more like another line of before is that one.
    .filter(({ j, like }) => twins.every((i) => compare(like, around(i, j)) > 0))
    .sort((x, y) => compare(y.like, x.like));
  if (best) return second && compare(best.like, second.like) === 0 ? null : best.j;
  // What is above it changed, but there is no other line like it.
  return tells(line) && !twins.length && candidates.length === 1 ? candidates[0] : null;
}
