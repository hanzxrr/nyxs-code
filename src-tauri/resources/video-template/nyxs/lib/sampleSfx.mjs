// Recorded sound effects: takes from the user's sound library (made with their ElevenLabs key, see
// src-tauri/src/video/sfx_library.rs), used before the synthesized ones. Every recording is trimmed, leveled
// with the synthesized effects' levels, and cut or looped to the length asked for.
import { LEVELS, SFX, effectSecs, momentaryMax } from "./sfxSynth.mjs";
import { Bus, SR, fadeEdges, highpass } from "./synth.mjs";

/** A take played again by a later seed is told apart by a slight change of pitch, round after round. */
export const roundPitch = (round = 0) => [1, 1.06, 0.94, 1.1, 0.9][Math.max(0, Math.round(round)) % 5];

/** Read at another speed: a pitch of 2 is an octave up and half as long. */
function resample(bus, pitch) {
  if (Math.abs(pitch - 1) < 1e-6) return bus;
  const n = Math.max(1, Math.floor(bus.length / pitch));
  const out = new Bus(n);
  for (const [from, to] of [[bus.l, out.l], [bus.r, out.r]]) {
    for (let i = 0; i < n; i++) {
      const x = i * pitch;
      const k = Math.floor(x);
      const f = x - k;
      to[i] = (from[k] ?? 0) * (1 - f) + (from[k + 1] ?? from[k] ?? 0) * f;
    }
  }
  return out;
}

function slice(bus, start, end) {
  const out = new Bus(Math.max(1, end - start));
  out.l.set(bus.l.subarray(start, end));
  out.r.set(bus.r.subarray(start, end));
  return out;
}

function peakOf(bus) {
  let p = 0;
  for (let i = 0; i < bus.length; i++) p = Math.max(p, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
  return p;
}

/** Without the silence before and after it. */
function trimmed(bus) {
  const floor = peakOf(bus) * 10 ** (-42 / 20);
  let start = 0;
  while (start < bus.length - 1 && Math.abs(bus.l[start]) < floor && Math.abs(bus.r[start]) < floor) start++;
  let end = bus.length;
  while (end > start + 1 && Math.abs(bus.l[end - 1]) < floor && Math.abs(bus.r[end - 1]) < floor) end--;
  return slice(bus, Math.max(0, start - Math.round(0.004 * SR)), Math.min(bus.length, end + Math.round(0.02 * SR)));
}

/** As long as `secs`: cut with a fade, or looped with a crossfade so the join isn't heard. */
function fitted(bus, secs, bed) {
  const want = Math.max(1, Math.round(secs * SR));
  if (bus.length >= want) {
    const out = slice(bus, 0, want);
    for (const ch of [out.l, out.r]) fadeEdges(ch, 0, Math.min(bed ? 0.4 : 0.08, secs / 4));
    return out;
  }
  if (!bed) return bus;
  const fade = Math.min(Math.round(0.6 * SR), Math.floor(bus.length / 3));
  const out = new Bus(want);
  for (let at = 0; at < want; at += bus.length - fade) {
    for (let i = 0; i < bus.length && at + i < want; i++) {
      const fin = at > 0 && i < fade ? i / fade : 1;
      const fout = i >= bus.length - fade && at + bus.length < want ? (bus.length - i) / fade : 1;
      const g = Math.min(fin, fout);
      out.l[at + i] += bus.l[i] * g;
      out.r[at + i] += bus.r[i] * g;
    }
  }
  return out;
}

/** Where the sound is felt: its loudest moment near the start; a bed has none. */
function hitOf(bus, bed) {
  if (bed) return 0;
  const block = Math.round(0.01 * SR);
  const until = Math.min(bus.length, Math.round(1.2 * SR));
  let best = 0;
  let at = 0;
  for (let s = 0; s + block <= until; s += block) {
    let e = 0;
    for (let i = s; i < s + block; i++) e += bus.l[i] * bus.l[i] + bus.r[i] * bus.r[i];
    if (e > best * 1.6) {
      best = e;
      at = s;
    }
  }
  return at / SR;
}

/**
 * A recording made into an effect, from its decoded stereo bus at 48 kHz: the length asked for (its own when
 * none is), leveled for its group and with peaks under -3 dBFS.
 */
export function fromRecording(raw, kind, { secs, pitch = 1, looped = false } = {}) {
  const def = SFX[kind];
  if (!def) throw new Error(`Unknown sound "${kind}".`);
  // A take made to loop (an engine, a clock) goes on as long as asked, like a background.
  const bed = Boolean(def.bed) || looped;
  let bus = trimmed(resample(raw, pitch));
  const natural = bus.length / SR;
  const length = secs === undefined || secs === null ? (bed ? effectSecs(kind) : Math.min(natural, def.range[1])) : effectSecs(kind, secs);
  bus = fitted(bus, length, bed);
  for (const ch of [bus.l, bus.r]) {
    highpass(ch, 30);
    if (bed) fadeEdges(ch, Math.min(0.25, length / 4), Math.min(0.4, length / 4));
    else fadeEdges(ch, 0.003, Math.min(0.04, length / 6));
  }
  const loud = momentaryMax(bus);
  let gain = 10 ** ((LEVELS[def.level] - loud) / 20);
  const peak = peakOf(bus) * gain;
  if (peak > 10 ** (-3 / 20)) gain *= 10 ** (-3 / 20) / peak;
  for (let i = 0; i < bus.length; i++) {
    bus.l[i] *= gain;
    bus.r[i] *= gain;
  }
  return { bus, hitSecs: Math.min(hitOf(bus, bed), bus.length / SR) };
}
