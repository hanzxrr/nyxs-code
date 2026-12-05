// The clock of a narrated video: every frame comes from the voice's own word times, so a new take of
// the voice moves the whole picture with it and no shot has a number typed in.

/** One spoken word, as `voice` returns them and a captions clip keeps them. */
export type SpokenWord = { text: string; startMs: number; endMs: number };

export type Clock = {
  fps: number;
  /** Frame a line starts (lines count from 1). */
  line(n: number): number;
  /** Frame a line ends. */
  lineEnd(n: number): number;
  /** Frame of a word of a line, `lead` frames early so a reaction lands on it (default 2). `nth` picks a repeated word. */
  word(n: number, word: string, lead?: number, nth?: number): number;
  /** The frame after the last word, plus three: where the video ends. */
  end: number;
  /** 0..1, how open the mouth of whoever says line `n` is. */
  mouth(n: number): (frame: number) => number;
  /** A beat that says line `n`, or only from one of its words to another: spread it into a character's beat. */
  say(n: number, from?: string, to?: string): { at: number; say: number; mouth: (frame: number) => number };
  /** The same clock counted from a frame, for a scene that starts there. */
  from(start: number): Clock;
};

const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const split = (s: string) => s.split(/\s+/).filter((w) => clean(w));

/**
 * `words` is the voice's list, one entry per word in order; `lines` is the script, a sentence each. They
 * have to say the same: a mismatch is an error here and not a shot that lands on the wrong word.
 */
export function clock(words: readonly SpokenWord[], lines: readonly string[], fps = 30): Clock {
  const spoken = words.filter((w) => clean(w.text));
  const total = lines.reduce((n, l) => n + split(l).length, 0);
  if (spoken.length !== total) throw new Error(`The voice has ${spoken.length} words and the script ${total}: one entry per word, in order.`);
  let next = 0;
  const said = lines.map((text) =>
    split(text).map((w) => {
      const word = spoken[next++];
      if (clean(word.text) !== clean(w)) throw new Error(`The voice says "${word.text}" where the script says "${w}" (word ${next}).`);
      return word;
    }),
  );
  const toFrame = (ms: number) => Math.round((ms / 1000) * fps);
  const lineOf = (n: number) => {
    const l = said[n - 1];
    if (!l) throw new Error(`There is no line ${n}: the script has ${said.length}.`);
    return l;
  };
  const find = (n: number, word: string, nth: number) => {
    const hits = lineOf(n).filter((w) => clean(w.text).startsWith(clean(word)));
    if (!hits[nth]) throw new Error(`Line ${n} has no ${nth ? `${nth + 1}th ` : ""}word "${word}". It says: ${lines[n - 1]}`);
    return hits[nth];
  };
  const build = (start: number): Clock => ({
    fps,
    line: (n) => toFrame(lineOf(n)[0].startMs) - start,
    lineEnd: (n) => toFrame(lineOf(n).at(-1)!.endMs) - start,
    word: (n, word, lead = 2, nth = 0) => Math.max(0, toFrame(find(n, word, nth).startMs) - lead - start),
    end: toFrame(said.at(-1)?.at(-1)?.endMs ?? 0) + 3 - start,
    mouth: (n) => (frame) => {
      const ms = ((frame + start) / fps) * 1000;
      const w = lineOf(n).find((x) => ms >= x.startMs && ms < x.endMs);
      if (!w) return 0;
      const t = (ms - w.startMs) / Math.max(1, w.endMs - w.startMs);
      // About a syllable every three letters.
      const beats = Math.max(1, Math.round(clean(w.text).length / 3));
      return 0.25 + 0.65 * Math.abs(Math.sin(Math.PI * t * beats));
    },
    say(n, from, to) {
      const first = from === undefined ? lineOf(n)[0] : find(n, from, 0);
      const last = to === undefined ? lineOf(n).at(-1)! : find(n, to, 0);
      return { at: toFrame(first.startMs) - start, say: toFrame(last.endMs) - start, mouth: this.mouth(n) };
    },
    from: (frame) => build(start + frame),
  });
  return build(0);
}
