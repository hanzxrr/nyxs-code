// The sound side of a narration: each line's samples are trimmed, leveled and joined into one file,
// and the words' times follow every cut.
import { Bus, SR, measureLufs } from "./synth.mjs";

/** Windowed-sinc resampling of mono samples, good enough that a voice keeps its brightness. */
export function resample(x, from, to) {
  if (from === to || !x.length) return Float32Array.from(x);
  const ratio = to / from;
  const n = Math.round(x.length * ratio);
  const out = new Float32Array(n);
  const cutoff = Math.min(1, ratio);
  const half = Math.ceil(16 / cutoff);
  for (let i = 0; i < n; i++) {
    const pos = i / ratio;
    const c = Math.floor(pos);
    let sum = 0;
    let weight = 0;
    for (let j = c - half + 1; j <= c + half; j++) {
      if (j < 0 || j >= x.length) continue;
      const d = pos - j;
      const t = d * cutoff * Math.PI;
      const w = (t === 0 ? 1 : Math.sin(t) / t) * (0.5 + 0.5 * Math.cos((Math.PI * d) / half));
      sum += x[j] * w;
      weight += w;
    }
    out[i] = weight ? sum / weight : 0;
  }
  return out;
}

const FRAME = 0.01;

/** Loudness per 10 ms, as RMS. */
function envelope(x, rate) {
  const size = Math.round(rate * FRAME);
  const out = [];
  for (let s = 0; s < x.length; s += size) {
    let e = 0;
    const end = Math.min(x.length, s + size);
    for (let i = s; i < end; i++) e += x[i] * x[i];
    out.push(Math.sqrt(e / Math.max(1, end - s)));
  }
  return out;
}

/** Stretches, in seconds, quieter than `ratio` of the line's loud parts. */
export function quietRanges(x, rate, minSecs, ratio = 0.02) {
  const env = envelope(x, rate);
  const loud = [...env].sort((a, b) => a - b)[Math.floor(env.length * 0.95)] ?? 0;
  const limitAt = loud * ratio;
  const out = [];
  let from = -1;
  for (let i = 0; i <= env.length; i++) {
    const quiet = i < env.length && env[i] <= limitAt;
    if (quiet && from < 0) from = i;
    if (!quiet && from >= 0) {
      if ((i - from) * FRAME >= minSecs || from === 0 || i === env.length) out.push([from * FRAME, Math.min(i * FRAME, x.length / rate)]);
      from = -1;
    }
  }
  return out;
}

/** What to cut of a line: the silence around it and whatever a pause has over `maxPauseSecs`. */
export function planCuts(quiet, durationSecs, maxPauseSecs, keepBefore = 0.02, keepAfter = 0.06) {
  const cuts = [];
  for (const [a, b] of quiet) {
    if (a <= 0.001) cuts.push([0, Math.max(0, b - keepBefore)]);
    else if (b >= durationSecs - 0.02) cuts.push([Math.min(durationSecs, a + keepAfter), durationSecs]);
    else if (b - a > maxPauseSecs) {
      const over = b - a - maxPauseSecs;
      const mid = (a + b) / 2;
      cuts.push([mid - over / 2, mid + over / 2]);
    }
  }
  return cuts.filter(([a, b]) => b - a > 0.005);
}

/** A moment of the uncut line, in the cut one. */
export const afterCuts = (t, cuts) => t - cuts.reduce((gone, [a, b]) => gone + Math.max(0, Math.min(t, b) - a) * (t > a ? 1 : 0), 0);

/** Removes the stretches, with a short fade over each join so it doesn't click. */
export function applyCuts(x, rate, cuts) {
  if (!cuts.length) return Float32Array.from(x);
  const pieces = [];
  let from = 0;
  for (const [a, b] of cuts) {
    pieces.push(x.slice(from, Math.round(a * rate)));
    from = Math.round(b * rate);
  }
  pieces.push(x.slice(from));
  const fade = Math.round(rate * 0.004);
  const out = new Float32Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    for (let i = 0; i < p.length; i++) {
      const g = Math.min(1, (i + 1) / fade, (p.length - i) / fade);
      out[at + i] = p[i] * g;
    }
    at += p.length;
  }
  return out;
}

const mono = (x) => {
  const bus = new Bus(x.length);
  bus.l.set(x);
  bus.r.set(x);
  return bus;
};

/** LUFS of mono samples as they'll sound (both channels). Too short to measure: from its RMS. */
export function loudnessOf(x) {
  if (x.length >= SR * 0.4) return measureLufs(mono(x));
  let e = 0;
  for (const v of x) e += v * v;
  return 10 * Math.log10((2 * e) / Math.max(1, x.length) + 1e-12) - 0.7;
}

/** Evens out loud and quiet words: what a voice needs to stay over music and effects. */
export function compressVoice(x, thresholdDb, ratio = 3) {
  const atk = Math.exp(-1 / (0.003 * SR));
  const rel = Math.exp(-1 / (0.12 * SR));
  let env = 0;
  for (let i = 0; i < x.length; i++) {
    const level = Math.abs(x[i]);
    env = level > env ? atk * env + (1 - atk) * level : rel * env + (1 - rel) * level;
    const over = 20 * Math.log10(env + 1e-9) - thresholdDb;
    if (over > 0) x[i] *= 10 ** ((-over * (1 - 1 / ratio)) / 20);
  }
  return x;
}

/**
 * Spreads the sharp pulses of a voice in time, as radio does: it sounds the same and its peaks drop
 * 2 to 3 dB, so it can be as loud with less limiting.
 */
export function rotatePhase(x, hz = 200, stages = 8) {
  const w = (2 * Math.PI * hz) / SR;
  const alpha = Math.sin(w) / 1.4;
  const c = (1 - alpha) / (1 + alpha);
  const d = (-2 * Math.cos(w)) / (1 + alpha);
  for (let k = 0; k < stages; k++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = c * x[i] + d * x1 + x2 - d * y1 - c * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = y;
      x[i] = y;
    }
  }
  return x;
}

/**
 * A limiter for a voice: it only ducks the few milliseconds around a peak. The mix's own (`limit`)
 * recovers so slowly that every syllable would come down with its first peak.
 */
export function limitVoice(x, ceiling, windowSecs = 0.004) {
  const half = Math.max(1, Math.round((windowSecs * SR) / 2));
  const n = x.length;
  const needed = (i) => (i < 0 || i >= n ? 1 : Math.min(1, ceiling / Math.max(Math.abs(x[i]), 1e-9)));
  // The smallest gain within `half` on each side, then its average over the same width: always
  // enough at the peak itself, and smooth.
  const low = new Float32Array(n + 2 * half);
  const queue = new Int32Array(n + 4 * half + 1);
  let head = 0;
  let tail = 0;
  for (let i = -half; i < n + 2 * half; i++) {
    const g = needed(i);
    while (tail > head && needed(queue[tail - 1]) >= g) tail--;
    queue[tail++] = i;
    const center = i - half;
    if (center < -half) continue;
    while (queue[head] < center - half) head++;
    low[center + half] = needed(queue[head]);
  }
  let sum = 0;
  const out = new Float32Array(n);
  for (let j = 0; j < low.length; j++) {
    sum += low[j];
    if (j > 2 * half) sum -= low[j - 2 * half - 1];
    const i = j - 2 * half;
    if (i >= 0 && i < n) out[i] = x[i] * Math.min(sum / (2 * half + 1), 1);
  }
  x.set(out);
  return x;
}

/** A gentle rumble filter. */
function highpass(x, hz) {
  const a = Math.exp((-2 * Math.PI * hz) / SR);
  let lp = 0;
  for (let i = 0; i < x.length; i++) {
    lp = (1 - a) * x[i] + a * lp;
    x[i] -= lp;
  }
  return x;
}

/**
 * Joins the lines into one narration. `lines`: `[{ samples, rate, words: [{ text, start, end }],
 * pauseSecs?, speaker?, group? }]`, times in seconds of that line. Parts with the same `group` are one
 * written line said by several speakers. Everything comes back in seconds of the whole: `parts` as
 * they came, `lines` with each group as one. `turnSecs` is the least silence between two speakers.
 */
export function assemble(lines, { gapSecs = 0.09, turnSecs = 0.16, maxPauseSecs = 0.2, loudness = -16, ceilingDb = -1.5 } = {}) {
  const parts = lines.map((line, index) => {
    const duration = line.samples.length / line.rate;
    const cuts = planCuts(quietRanges(line.samples, line.rate, 0.05), duration, maxPauseSecs);
    const cut = highpass(resample(applyCuts(line.samples, line.rate, cuts), line.rate, SR), 60);
    // Lines made at different times (a redone one) come out at the same level.
    const gain = 10 ** (Math.max(-12, Math.min(18, loudness - loudnessOf(cut))) / 20);
    for (let i = 0; i < cut.length; i++) cut[i] *= gain;
    const end = cut.length / SR;
    const words = line.words.map((w) => {
      const start = Math.min(end, Math.max(0, afterCuts(w.start, cuts)));
      return { text: w.text, start, end: Math.min(end, Math.max(start + 0.02, afterCuts(w.end, cuts))) };
    });
    return { samples: cut, words, speaker: line.speaker ?? "", group: line.group ?? index, pauseSecs: line.pauseSecs };
  });
  parts.forEach((p, i) => {
    const next = parts[i + 1];
    const turns = next && next.speaker !== p.speaker;
    p.pause = p.pauseSecs ?? (turns ? Math.max(gapSecs, turnSecs) : next && next.group === p.group ? 0 : gapSecs);
  });
  const total = parts.reduce((n, p, i) => n + p.samples.length + (i < parts.length - 1 ? Math.round(p.pause * SR) : 0), 0);
  const all = new Float32Array(total);
  let at = 0;
  const placed = parts.map((p) => {
    all.set(p.samples, at);
    const start = at / SR;
    at += p.samples.length;
    const end = at / SR;
    at += Math.round(p.pause * SR);
    return { speaker: p.speaker, group: p.group, start, end, words: p.words.map((w) => ({ text: w.text, start: w.start + start, end: w.end + start })) };
  });
  compressVoice(rotatePhase(all), loudness - 2);
  const ceiling = 10 ** (ceilingDb / 20);
  // The limiter takes some level off, so aim, measure and correct.
  for (let pass = 0; pass < 6; pass++) {
    const off = loudness - loudnessOf(all);
    if (pass > 0 && Math.abs(off) < 0.1) break;
    const gain = 10 ** (off / 20);
    for (let i = 0; i < all.length; i++) all[i] *= gain;
    limitVoice(all, ceiling);
  }
  const bus = mono(all);
  let peak = 0;
  for (const v of all) peak = Math.max(peak, Math.abs(v));
  return {
    bus,
    lines: byGroup(placed).map((l) => ({ start: ms(l.start), end: ms(l.end), words: l.words.map((w) => ({ text: w.text, start: ms(w.start), end: ms(w.end) })) })),
    parts: placed.map((p) => ({ speaker: p.speaker, line: p.group, start: ms(p.start), end: ms(p.end), lufs: Math.round(loudnessOf(all.subarray(Math.round(p.start * SR), Math.round(p.end * SR))) * 10) / 10 })),
    durationSecs: ms(total / SR),
    lufs: Math.round(loudnessOf(all) * 10) / 10,
    peakDb: Math.round(20 * Math.log10(peak + 1e-9) * 10) / 10,
    pace: paceOf(placed),
  };
}

function byGroup(placed) {
  const out = [];
  let last = null;
  for (const p of placed) {
    if (last && p.group === last.group) {
      last.end = p.end;
      last.words = [...last.words, ...p.words];
    } else out.push((last = { group: p.group, start: p.start, end: p.end, words: p.words }));
  }
  return out;
}

/**
 * The mix where only `speaker` is heard. The cut is in the middle of the silence between two voices,
 * so a word's tail stays whole, and fades so that all the speakers together are exactly the mix.
 */
export function onlySpeaker(bus, parts, speaker) {
  const out = new Bus(bus.length);
  const fade = Math.round(0.004 * SR);
  const borders = parts.slice(1).map((p, i) => Math.round(((parts[i].end + p.start) / 2) * SR));
  parts.forEach((p, i) => {
    if (p.speaker !== speaker) return;
    const from = borders[i - 1] ?? 0;
    const to = borders[i] ?? bus.length;
    for (let n = Math.max(0, from - fade); n < Math.min(bus.length, to + fade); n++) {
      const opens = i === 0 ? 1 : Math.min(1, Math.max(0, (n - from + fade) / (2 * fade)));
      const closes = i === borders.length ? 0 : Math.min(1, Math.max(0, (n - to + fade) / (2 * fade)));
      out.l[n] += bus.l[n] * (opens - closes);
      out.r[n] += bus.r[n] * (opens - closes);
    }
  });
  return out;
}

const ms = (secs) => Math.round(secs * 1000) / 1000;

/** Words per second from the first word to the end of the last, pauses included. */
export function paceOf(lines) {
  const words = lines.flatMap((l) => l.words);
  if (!words.length) return 0;
  const secs = words.at(-1).end - words[0].start;
  return secs > 0 ? Math.round((words.length / secs) * 100) / 100 : 0;
}
