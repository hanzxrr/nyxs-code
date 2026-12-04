// The sound effects, in plain JS with nothing to install: every one is synthesized here, from a seed,
// so the same request always gives the same file and nothing is sampled or licensed.
//
// A recipe gets {random, secs, pitch, power} and returns {buf, hit}: `hit` is the second the viewer
// feels as "the moment" (a whoosh's peak, a riser's end, a hit's attack), which is what lands on the
// requested frame.
import { Bus, SR, addPartial, fadeEdges, highpass, lowpass, measureLufs, reverb, seededRandom } from "./synth.mjs";

const TAU = Math.PI * 2;
const count = (secs) => Math.max(1, Math.round(secs * SR));
const silence = (secs) => new Float32Array(count(secs));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const between = (random, a, b) => a + random() * (b - a);

/** How loud each group sits, as its loudest 0.4 s in LUFS: under a voice mixed around -16. */
export const LEVELS = { strong: -19, normal: -23, small: -26, bed: -32 };
/** The room around each group: [reverb seconds, wet gain]. Beds are already a space. */
const ROOMS = { strong: [1.1, 0.16], normal: [0.6, 0.12], small: [0.45, 0.1], bed: [0, 0] };

function noise(secs, random) {
  const out = silence(secs);
  for (let i = 0; i < out.length; i++) out[i] = random() * 2 - 1;
  return out;
}

/** Noise that falls 6 dB an octave: wind, surf and rumbles. */
function brown(secs, random) {
  const out = silence(secs);
  let v = 0;
  for (let i = 0; i < out.length; i++) {
    v = v * 0.996 + (random() * 2 - 1) * 0.09;
    out[i] = v;
  }
  return out;
}

function shape(buf, envelope) {
  for (let i = 0; i < buf.length; i++) buf[i] *= envelope(i / SR);
  return buf;
}

function place(out, voice, at, gain = 1) {
  const start = Math.round(at * SR);
  const n = Math.min(voice.length, out.length - start);
  for (let i = Math.max(0, -start); i < n; i++) out[start + i] += voice[i] * gain;
  return out;
}

/** A state-variable bandpass (peak gain 1), with a fixed or per-second center. */
function bandpass(buf, center, q = 1) {
  const fixed = typeof center === "number";
  const tune = (hz) => Math.tan((Math.PI * Math.max(20, Math.min(hz, SR * 0.45))) / SR);
  let g = fixed ? tune(center) : 0;
  const k = 1 / q;
  let ic1 = 0;
  let ic2 = 0;
  for (let i = 0; i < buf.length; i++) {
    if (!fixed) g = tune(center(i / SR));
    const a1 = 1 / (1 + g * (g + k));
    const v3 = buf[i] - ic2;
    const v1 = a1 * ic1 + g * a1 * v3;
    ic2 += 2 * g * v1;
    ic1 = 2 * v1 - ic1;
    buf[i] = v1 * k;
  }
  return buf;
}

/** A sine whose pitch follows `hz(t)`. */
function sweep(secs, hz, envelope) {
  const out = silence(secs);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    ph += (TAU * hz(t)) / SR;
    out[i] = Math.sin(ph) * envelope(t);
  }
  return out;
}

/** A struck object: partials [hz, gain, decay per second] plus a short noisy contact. */
function struck(secs, partials, random, { click = 0.2, clickHz = 4000, clickDecay = 300 } = {}) {
  const out = silence(secs);
  for (const [hz, gain, decay] of partials) addPartial(out, hz, gain, decay);
  if (click > 0) {
    const tap = lowpass(noise(Math.min(secs, 0.06), random), clickHz);
    for (let i = 0; i < tap.length; i++) out[i] += tap[i] * click * Math.exp((-i / SR) * clickDecay);
  }
  return out;
}

const VOWELS = {
  a: [730, 1150, 2500, 3500],
  o: [520, 880, 2450, 3400],
  u: [330, 800, 2300, 3300],
  e: [520, 1800, 2550, 3600],
};

/**
 * A cartoon throat: a buzzy source and some breath through four formants. `f0`, `amp` and `breath`
 * are functions of time; `size` scales the formants (a child above 1, a big man below).
 */
function throat(secs, { f0, amp, breath, vowel, size = 1 }, random) {
  const n = count(secs);
  const src = new Float32Array(n);
  let t = random();
  let wobble = 0;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const time = i / SR;
    wobble += (random() * 2 - 1 - wobble) * 0.002;
    const inc = (f0(time) * (1 + wobble * 0.5)) / SR;
    t += inc;
    if (t >= 1) t -= 1;
    let v = 2 * t - 1;
    if (t < inc) v -= 2 * (t / inc) - (t / inc) ** 2 - 1;
    else if (t > 1 - inc) v -= ((t - 1) / inc) ** 2 + 2 * ((t - 1) / inc) + 1;
    lp += 0.16 * (v - lp);
    src[i] = lp * amp(time) + (random() * 2 - 1) * 0.5 * breath(time);
  }
  const out = new Float32Array(n);
  const gains = [1, 0.7, 0.3, 0.14];
  VOWELS[vowel].forEach((hz, k) => {
    const band = bandpass(Float32Array.from(src), hz * size, 5 + k * 1.5);
    for (let i = 0; i < n; i++) out[i] += band[i] * gains[k] * 2.2;
  });
  return out;
}

/** A person laughing: bursts of "ha" that fall in pitch and strength. */
function oneLaugh(secs, random, pitch) {
  const woman = random() < 0.45;
  const base = (woman ? between(random, 210, 300) : between(random, 115, 175)) * pitch;
  const rate = between(random, 4.6, 5.9);
  const start = random() * 0.22;
  const bursts = Math.max(3, Math.floor((secs - start) * rate * between(random, 0.75, 1)));
  const local = (t) => {
    const x = (t - start) * rate;
    const i = Math.floor(x);
    return i < 0 || i >= bursts ? null : { i, f: x - i };
  };
  const fall = (i) => 1 - 0.65 * (i / bursts);
  const open = 0.62;
  return throat(secs, {
    f0: (t) => {
      const b = local(t);
      return b ? base * (1.35 - 0.4 * (b.i / bursts)) * (1.1 - 0.25 * b.f) : base;
    },
    amp: (t) => {
      const b = local(t);
      return b && b.f > 0.14 && b.f < open ? Math.sin((Math.PI * (b.f - 0.14)) / (open - 0.14)) ** 0.7 * fall(b.i) : 0;
    },
    breath: (t) => {
      const b = local(t);
      return b && b.f < open ? (b.f < 0.2 ? 0.55 : 0.08) * fall(b.i) : 0;
    },
    vowel: random() < 0.7 ? "a" : "e",
    size: woman ? 1.15 : between(random, 0.92, 1.04),
  }, random);
}

/** Someone talking, with no words: syllables of random vowels and pitch. */
function oneMurmur(secs, random, pitch) {
  const base = between(random, 95, 210) * pitch;
  const rate = between(random, 3, 4.6);
  const gates = Array.from({ length: Math.ceil(secs * rate) + 2 }, () => (random() < 0.72 ? between(random, 0.4, 1) : 0));
  const tones = gates.map(() => between(random, 0.85, 1.2));
  const off = random();
  const at = (t) => {
    const x = t * rate + off;
    return { i: Math.floor(x), f: x - Math.floor(x) };
  };
  return throat(secs, {
    f0: (t) => {
      const s = at(t);
      return base * lerp(tones[s.i], tones[s.i + 1] ?? 1, s.f);
    },
    amp: (t) => {
      const s = at(t);
      return gates[s.i] * Math.sin(Math.PI * s.f) ** 0.8;
    },
    breath: (t) => 0.1 * gates[at(t).i],
    vowel: ["a", "o", "u", "e"][Math.floor(random() * 4)],
    size: between(random, 0.9, 1.2),
  }, random);
}

/** A held shout that swoops up and settles. */
function oneShout(secs, random, pitch, vowel = "e") {
  const base = between(random, 150, 330) * pitch;
  const start = random() * 0.25;
  const len = (secs - start) * between(random, 0.6, 0.95);
  return throat(secs, {
    f0: (t) => base * (1.1 + 0.3 * Math.sin(Math.PI * clamp01((t - start) / len)) + 0.01 * Math.sin(TAU * 5.5 * t)),
    amp: (t) => (t < start ? 0 : Math.min(1, (t - start) * 14) * clamp01((start + len - t) * 3)),
    breath: (t) => (t < start || t > start + len ? 0 : 0.2),
    vowel,
    size: between(random, 0.95, 1.2),
  }, random);
}

/** Several people in stereo. */
function group(secs, people, random, make, spread = 0.8) {
  const bus = new Bus(count(secs));
  for (let i = 0; i < people; i++) {
    const pan = people === 1 ? 0 : (i / (people - 1) - 0.5) * 2 * spread;
    bus.add(make(i), 0, between(random, 0.6, 1) / Math.sqrt(people), pan);
  }
  return bus;
}

function clapOnce(random) {
  const hz = between(random, 900, 1900);
  return shape(bandpass(noise(0.06, random), hz, 1.4), (t) => Math.min(1, t * 4000) * Math.exp(-t * 110));
}

function claps(secs, people, random) {
  const bus = new Bus(count(secs));
  for (let p = 0; p < people; p++) {
    const rate = between(random, 3.4, 5.2);
    const pan = between(random, -0.85, 0.85);
    for (let t = random() / rate; t < secs; t += (1 + between(random, -0.12, 0.12)) / rate) {
      const fade = Math.min(1, t * 3) * clamp01((secs - t) * 1.4);
      bus.add(clapOnce(random), t, (fade * between(random, 0.5, 1)) / Math.sqrt(people), pan);
    }
  }
  return bus;
}

/** Cracks and splinters: short resonant bursts at random moments. */
function splinters(secs, density, random, { low = 400, high = 2600, envelope = () => 1 } = {}) {
  const out = silence(secs);
  for (let t = 0; t < secs; t += (-Math.log(1 - random() * 0.999)) / density) {
    const e = envelope(t);
    if (e <= 0) continue;
    const hz = low * (high / low) ** random();
    place(out, shape(bandpass(noise(0.05, random), hz, 3), (x) => Math.exp(-x * between(random, 90, 200))), t, e * between(random, 0.4, 1.6));
  }
  return out;
}

/** Wood rubbing on wood: stick-slip pulses, quickening and slowing, through a few wooden resonances. */
function creaking(secs, random, pitch, from = 38, to = 70) {
  const src = silence(secs);
  let t = 0.02;
  const phase = random() * TAU;
  while (t < secs) {
    const x = t / secs;
    const rate = lerp(from, to, Math.sin(Math.PI * x)) * (1 + 0.25 * Math.sin(TAU * 1.7 * t + phase)) * pitch;
    const i = Math.round(t * SR);
    if (i < src.length) src[i] += Math.sin(Math.PI * x) ** 0.6 * between(random, 0.5, 1);
    t += (1 + between(random, -0.14, 0.14)) / rate;
  }
  const out = silence(secs);
  for (const [hz, q, gain] of [[310, 14, 1], [540, 18, 0.9], [870, 20, 0.7], [1420, 22, 0.45], [2300, 18, 0.22]]) {
    const band = bandpass(Float32Array.from(src), hz * pitch * between(random, 0.96, 1.04), q);
    for (let i = 0; i < out.length; i++) out[i] += band[i] * gain * q;
  }
  return out;
}

function dripSound(random, pitch) {
  const hz = between(random, 520, 1100) * pitch;
  return sweep(0.16, (t) => hz * (1 + 1.6 * clamp01(t / 0.07) ** 2), (t) => Math.min(1, t * 600) * Math.exp(-t * 26));
}

function stepSound(random, pitch, hard) {
  const out = silence(0.22);
  place(out, sweep(0.14, (t) => (70 + 60 * Math.exp(-t * 60)) * pitch, (t) => Math.exp(-t * 32)), 0, 0.9);
  place(out, shape(bandpass(noise(0.08, random), between(random, 900, 1500) * pitch, 1.1), (t) => Math.exp(-t * 70)), 0, 0.9 * hard);
  place(out, shape(highpass(noise(0.07, random), 2500), (t) => Math.exp(-t * 60)), 0.045, 0.16 * hard);
  return out;
}

function boomSound(secs, random, pitch) {
  const out = silence(secs);
  place(out, sweep(secs, (t) => (34 + 95 * Math.exp(-t * 11)) * pitch, (t) => Math.min(1, t * 900) * Math.exp(-t * (3.2 / secs) * 1.6)), 0, 1.1);
  const blast = lowpass(noise(secs, random), (i) => 240 + 7200 * Math.exp((-i / SR) * 7));
  place(out, shape(blast, (t) => Math.min(1, t * 700) * Math.exp(-t * (4.2 / secs))), 0, 1.2);
  const rumble = lowpass(brown(secs, random), 160);
  place(out, shape(rumble, (t) => Math.min(1, t * 6) * clamp01((secs - t) / secs) ** 1.5), 0, 2.2);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.7);
  return out;
}

/** Steps on a surface, one every half second or so. */
function surfaceStep(surface, random, pitch) {
  const out = silence(0.4);
  if (surface === "wood") {
    place(out, struck(0.3, [[160 * pitch, 0.9, 22], [410 * pitch, 0.5, 30], [980 * pitch, 0.2, 45]], random, { click: 0.5, clickHz: 3000 }), 0, 0.8);
  } else if (surface === "gravel" || surface === "snow") {
    const snow = surface === "snow";
    place(out, sweep(0.12, (t) => (60 + 40 * Math.exp(-t * 50)) * pitch, (t) => Math.exp(-t * 30)), 0, 0.5);
    place(out, splinters(0.22, snow ? 260 : 160, random, { low: snow ? 700 : 1100, high: snow ? 2400 : 6000, envelope: (t) => Math.sin(Math.PI * clamp01(t / 0.2)) }), 0.01, snow ? 0.5 : 0.8);
    if (snow) place(out, shape(bandpass(noise(0.2, random), 1100 * pitch, 2), (t) => Math.sin(Math.PI * clamp01(t / 0.2)) * 0.6), 0.01, 0.5);
  } else if (surface === "water") {
    place(out, shape(lowpass(noise(0.3, random), (i) => (600 + 3500 * Math.exp((-i / SR) * 14)) * pitch), (t) => Math.min(1, t * 200) * Math.exp(-t * 12)), 0, 0.8);
    for (let i = 0; i < 4; i++) place(out, dripSound(random, pitch * 1.2), 0.05 + random() * 0.2, between(random, 0.05, 0.12));
  } else {
    place(out, sweep(0.12, (t) => (55 + 30 * Math.exp(-t * 40)) * pitch, (t) => Math.exp(-t * 28)), 0, 0.6);
    place(out, splinters(0.2, 120, random, { low: 1800, high: 5200, envelope: (t) => Math.exp(-t * 14) }), 0, 0.45);
    place(out, shape(bandpass(noise(0.2, random), 3200, 0.8), (t) => Math.exp(-t * 18)), 0, 0.2);
  }
  return out;
}

function stepsOn(surface, secs, random, pitch) {
  const bus = new Bus(count(secs));
  for (let t = 0.02, i = 0; t < secs - 0.25; t += between(random, 0.46, 0.54), i++) bus.add(surfaceStep(surface, random, pitch * between(random, 0.94, 1.06)), t, between(random, 0.75, 1), i % 2 ? 0.15 : -0.15);
  return bus;
}

/** One syllable of an animal's voice: a pitch curve through a vowel. */
function call(secs, random, { f0, vowel, size = 1, breath = 0.15, rasp = 0, attack = 80 }) {
  const v = throat(secs, { f0, amp: (t) => Math.min(1, t * attack) * Math.sin(Math.PI * clamp01(t / secs)) ** 0.35, breath: (t) => breath * Math.sin(Math.PI * clamp01(t / secs)), vowel, size }, random);
  if (rasp > 0) for (let i = 0; i < v.length; i++) v[i] = Math.tanh(v[i] * (1 + rasp * 6)) * (1 + rasp);
  return v;
}

/** A vowel that turns into another over its length (a meow: "ee-a-oo"). */
function glide(secs, random, { f0, from, to, size = 1, breath = 0.1 }) {
  const a = call(secs, random, { f0, vowel: from, size, breath });
  const b = call(secs, random, { f0, vowel: to, size, breath });
  for (let i = 0; i < a.length; i++) {
    const t = smooth(clamp01((i / SR / secs - 0.25) / 0.5));
    a[i] = a[i] * (1 - t) + b[i] * t;
  }
  return a;
}
const smooth = (t) => t * t * (3 - 2 * t);

/** A whistled bird note: a fast slide with a flutter. */
function chirp(random, pitch) {
  const len = between(random, 0.05, 0.16);
  const from = between(random, 2600, 5200) * pitch;
  const to = from * between(random, 0.55, 1.5);
  const flutter = between(random, 0, 1) < 0.4 ? between(random, 40, 90) : 0;
  return sweep(len, (t) => lerp(from, to, t / len) * (1 + 0.06 * Math.sin(TAU * flutter * t)), (t) => Math.sin(Math.PI * clamp01(t / len)) ** 1.5);
}

/** A little song: a few notes, quick, and a pause. */
function song(secs, random, pitch) {
  const out = silence(secs);
  let t = 0.03;
  while (t < secs - 0.2) {
    const notes = Math.floor(between(random, 3, 8));
    for (let i = 0; i < notes && t < secs - 0.2; i++) {
      const c = chirp(random, pitch);
      place(out, c, t, between(random, 0.5, 1));
      t += c.length / SR + between(random, 0.015, 0.06);
    }
    t += between(random, 0.25, 0.9);
  }
  return out;
}

function crickets(secs, random, pitch) {
  const out = silence(secs);
  const hz = between(random, 4200, 5200) * pitch;
  const every = between(random, 0.45, 0.8);
  for (let t = random() * every; t < secs - 0.1; t += every * between(random, 0.95, 1.05)) {
    for (let p = 0; p < 3; p++) place(out, sweep(0.022, () => hz, (x) => Math.sin(Math.PI * clamp01(x / 0.022))), t + p * 0.032, 1);
  }
  return out;
}

/** A saw wave: for engines, horns and stings. */
function saw(secs, hz, envelope) {
  const out = silence(secs);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    ph += hz(t) / SR;
    out[i] = (2 * (ph % 1) - 1) * envelope(t);
  }
  return out;
}

const BELL = [[0.5, 0.35, 0.5], [1, 0.8, 0.8], [1.19, 0.45, 1.2], [1.5, 0.3, 1.6], [2, 0.55, 1.4], [2.52, 0.24, 2.4], [3.01, 0.18, 3.2], [4.1, 0.12, 5], [5.4, 0.08, 8]];

/** Every effect: its loudness group, its length when none is asked for, the lengths that make sense,
 *  what it is (the agent reads it) and how it's made. */
export const SFX = {
  hit: {
    level: "strong", secs: 0.7, range: [0.4, 1.2], about: "low dramatic impact under a reveal or a landing",
    make: ({ random, secs, pitch }) => {
      const out = sweep(secs, (t) => (46 + 120 * Math.exp(-t * 34)) * pitch, (t) => Math.exp(-t * 7));
      place(out, shape(lowpass(noise(0.3, random), 2400), (t) => Math.exp(-t * 26)), 0, 0.5);
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.8);
      return { buf: out, hit: 0 };
    },
  },
  thud: {
    level: "normal", secs: 0.4, range: [0.25, 0.8], about: "something heavy or soft dropped on the floor",
    make: ({ random, secs, pitch }) => {
      const out = sweep(secs, (t) => (62 + 70 * Math.exp(-t * 45)) * pitch, (t) => Math.exp(-t * 15));
      place(out, shape(lowpass(noise(0.12, random), 700), (t) => Math.exp(-t * 45)), 0, 0.9);
      return { buf: out, hit: 0 };
    },
  },
  punch: {
    level: "normal", secs: 0.3, range: [0.2, 0.5], about: "comic smack",
    make: ({ random, secs, pitch }) => {
      const out = sweep(secs, (t) => (90 + 160 * Math.exp(-t * 60)) * pitch, (t) => Math.exp(-t * 24));
      place(out, shape(bandpass(noise(0.12, random), 1500 * pitch, 0.8), (t) => Math.exp(-t * 60)), 0, 1.6);
      return { buf: out, hit: 0 };
    },
  },
  boom: {
    level: "strong", secs: 2.2, range: [1, 4], about: "explosion",
    make: ({ random, secs, pitch }) => {
      const out = boomSound(secs, random, pitch);
      place(out, splinters(secs, 26, random, { low: 200, high: 1500, envelope: (t) => (t < 0.1 ? 0 : 0.3 * Math.exp(-t * 1.6)) }), 0, 1);
      return { buf: out, hit: 0 };
    },
  },
  cannon: {
    level: "strong", secs: 1.4, range: [0.8, 2.5], about: "one cannon shot",
    make: ({ random, secs, pitch }) => {
      const out = boomSound(secs, random, pitch * 1.25);
      place(out, shape(highpass(noise(0.05, random), 1200), (t) => Math.exp(-t * 130)), 0, 1.1);
      return { buf: out, hit: 0 };
    },
  },
  crash: {
    level: "strong", secs: 1.6, range: [0.8, 3], about: "a structure breaking apart: wood, debris falling",
    make: ({ random, secs, pitch }) => {
      const out = shape(lowpass(noise(secs, random), (i) => 500 + 5200 * Math.exp((-i / SR) * 5)), (t) => Math.exp(-t * 6));
      place(out, sweep(0.5, (t) => (55 + 70 * Math.exp(-t * 20)) * pitch, (t) => Math.exp(-t * 9)), 0, 0.9);
      place(out, splinters(secs, 60, random, { envelope: (t) => Math.exp(-t * (3 / secs)) }), 0, 1.1);
      return { buf: out, hit: 0 };
    },
  },
  glass: {
    level: "normal", secs: 1.1, range: [0.6, 2], about: "glass breaking",
    make: ({ random, secs, pitch }) => {
      const out = shape(highpass(noise(secs, random), 2600), (t) => Math.exp(-t * 26) * 0.9);
      for (let i = 0; i < 34; i++) {
        const t = 0.4 * secs * random() ** 2.2;
        const hz = between(random, 2300, 8200) * pitch;
        place(out, struck(0.35, [[hz, 0.5, 16], [hz * 1.47, 0.25, 24]], random, { click: 0.1, clickHz: 9000 }), t, between(random, 0.1, 0.5));
      }
      return { buf: out, hit: 0 };
    },
  },
  crack: {
    level: "strong", secs: 0.5, range: [0.25, 1], about: "wood or rock snapping once",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (const [at, gain] of [[0, 1], [0.018, 0.6], [0.05, 0.45]]) {
        place(out, struck(0.22, [[420 * pitch, 0.5, 34], [780 * pitch, 0.5, 40], [1500 * pitch, 0.35, 55]], random, { click: 1.4, clickHz: 7000, clickDecay: 160 }), at, gain);
      }
      place(out, splinters(secs, 40, random, { envelope: (t) => 0.5 * Math.exp(-t * 11) }), 0, 1);
      return { buf: out, hit: 0 };
    },
  },
  creak: {
    level: "normal", secs: 1.2, range: [0.4, 6], about: "old wood under strain: a ship, a door, a bridge",
    make: ({ random, secs, pitch }) => ({ buf: creaking(secs, random, pitch), hit: secs * 0.5 }),
  },
  hammer: {
    level: "normal", secs: 0.35, range: [0.2, 0.6], about: "one hammer blow on wood with a metal ring",
    make: ({ random, secs, pitch }) => {
      const hz = between(random, 1250, 1400) * pitch;
      const out = struck(secs, [[hz, 0.28, 22], [hz * 2.71, 0.2, 30], [hz * 4.2, 0.12, 40]], random, { click: 1, clickHz: 6000 });
      place(out, sweep(0.18, (t) => (120 + 80 * Math.exp(-t * 70)) * pitch, (t) => Math.exp(-t * 26)), 0, 0.8);
      return { buf: out, hit: 0 };
    },
  },
  chain: {
    level: "normal", secs: 1, range: [0.4, 5], about: "chain rattling",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0.01; t < secs - 0.1; t += between(random, 0.03, 0.1)) {
        const hz = between(random, 1700, 3600) * pitch;
        place(out, struck(0.14, [[hz, 0.5, 45], [hz * 1.62, 0.35, 55], [hz * 2.4, 0.2, 70]], random, { click: 0.5, clickHz: 8000 }), t, between(random, 0.25, 1));
      }
      return { buf: out, hit: 0 };
    },
  },
  whoosh: {
    level: "normal", secs: 0.6, range: [0.25, 2], about: "something or the camera rushing past; the frame is its peak",
    make: ({ random, secs, pitch }) => {
      const peak = secs * 0.55;
      const rise = (t) => (t < peak ? (t / peak) ** 2 : Math.exp((-(t - peak) / (secs - peak)) * 3.2));
      const out = bandpass(noise(secs, random), (t) => (350 + 2300 * rise(t)) * pitch, 1.1);
      return { buf: fadeEdges(shape(out, (t) => rise(t)), 0.01, 0.06), hit: peak };
    },
  },
  whip: {
    level: "small", secs: 0.28, range: [0.15, 0.5], about: "very fast swish: a whip pan, a thrown object",
    make: ({ random, secs, pitch }) => {
      const peak = secs * 0.6;
      const rise = (t) => (t < peak ? (t / peak) ** 3 : Math.exp(-(t - peak) * 40));
      return { buf: fadeEdges(shape(bandpass(noise(secs, random), (t) => (900 + 4200 * rise(t)) * pitch, 1.4), rise), 0.004, 0.03), hit: peak };
    },
  },
  riser: {
    level: "normal", secs: 1.5, range: [0.5, 6], about: "tension building up; the frame is where it ends",
    make: ({ random, secs, pitch }) => {
      const out = bandpass(noise(secs, random), (t) => (300 + 5200 * (t / secs) ** 2.2) * pitch, 1.3);
      shape(out, (t) => (t / secs) ** 2.2);
      place(out, sweep(secs, (t) => (110 + 330 * (t / secs) ** 2) * pitch, (t) => 0.16 * (t / secs) ** 1.8), 0, 1);
      return { buf: fadeEdges(out, 0.02, 0.006), hit: secs };
    },
  },
  pop: {
    level: "small", secs: 0.14, range: [0.1, 0.3], about: "something appearing, a cork",
    make: ({ secs, pitch }) => ({ buf: sweep(secs, (t) => (320 + 620 * clamp01(t / 0.05)) * pitch, (t) => Math.min(1, t * 900) * Math.exp(-t * 34)), hit: 0 }),
  },
  boing: {
    level: "normal", secs: 0.8, range: [0.4, 1.5], about: "cartoon spring",
    make: ({ secs, pitch }) => {
      const hz = (t) => (190 + 60 * Math.sin(TAU * (13 - 6 * (t / secs)) * t) * Math.exp(-t * 3)) * pitch;
      const out = sweep(secs, hz, (t) => Math.exp(-t * 4.5));
      place(out, sweep(secs, (t) => hz(t) * 2.02, (t) => 0.4 * Math.exp(-t * 6)), 0, 1);
      return { buf: fadeEdges(out, 0.002, 0.05), hit: 0 };
    },
  },
  slide_up: {
    level: "small", secs: 0.6, range: [0.3, 1.5], about: "slide whistle going up",
    make: ({ secs, pitch }) => ({ buf: fadeEdges(sweep(secs, (t) => (520 + 900 * (t / secs) ** 1.4) * pitch * (1 + 0.006 * Math.sin(TAU * 6 * t)), () => 0.5), 0.03, 0.06), hit: 0 }),
  },
  slide_down: {
    level: "small", secs: 0.8, range: [0.3, 2], about: "slide whistle going down: a fall, a fail",
    make: ({ secs, pitch }) => ({ buf: fadeEdges(sweep(secs, (t) => (1500 - 1150 * (t / secs) ** 0.8) * pitch * (1 + 0.006 * Math.sin(TAU * 6 * t)), () => 0.5), 0.03, 0.08), hit: 0 }),
  },
  splash: {
    level: "strong", secs: 1.4, range: [0.6, 3], about: "something big falling in water",
    make: ({ random, secs, pitch }) => {
      const out = shape(lowpass(noise(secs, random), (i) => (900 + 5600 * Math.exp((-i / SR) * 4.5)) * pitch), (t) => Math.min(1, t * 120) * Math.exp(-t * (4.6 / secs)));
      place(out, sweep(0.35, (t) => (70 + 60 * Math.exp(-t * 14)) * pitch, (t) => Math.exp(-t * 11)), 0, 0.8);
      for (let i = 0; i < 18; i++) place(out, dripSound(random, pitch * 0.8), 0.1 + (secs - 0.3) * random() ** 1.4, between(random, 0.05, 0.16));
      return { buf: out, hit: 0 };
    },
  },
  plop: {
    level: "small", secs: 0.3, range: [0.2, 0.6], about: "a drop, a small thing in water",
    make: ({ random, secs, pitch }) => ({ buf: place(silence(secs), dripSound(random, pitch), 0, 1), hit: 0 }),
  },
  bubbles: {
    level: "small", secs: 1.5, range: [0.5, 8], about: "bubbles under water, sinking",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0.02; t < secs - 0.15; t += between(random, 0.025, 0.11)) {
        const hz = between(random, 260, 900) * pitch;
        place(out, sweep(0.09, (x) => hz * (1 + 5 * x), (x) => Math.sin((Math.PI * x) / 0.09) ** 0.8), t, between(random, 0.2, 0.8));
      }
      return { buf: out, hit: 0 };
    },
  },
  water: {
    level: "bed", secs: 4, range: [1, 60], bed: true, about: "harbor or river lapping (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (const side of [-0.7, 0.7]) {
        const off = random() * TAU;
        const swell = (t) => 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(TAU * 0.42 * t + off)) ** 2;
        bus.add(shape(bandpass(noise(secs, random), 620 * pitch, 0.6), swell), 0, 0.7, side);
        bus.add(shape(lowpass(brown(secs, random), 420), swell), 0, 1.1, side);
      }
      return { buf: bus, hit: 0 };
    },
  },
  rain: {
    level: "bed", secs: 4, range: [1, 60], bed: true, about: "rain (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (const side of [-0.8, 0.8]) {
        bus.add(lowpass(highpass(noise(secs, random), 900), 7500 * pitch), 0, 0.3, side);
        bus.add(splinters(secs, 70, random, { low: 1800, high: 5200 }), 0, 0.35, side);
      }
      return { buf: bus, hit: 0 };
    },
  },
  wind: {
    level: "bed", secs: 4, range: [1, 60], bed: true, about: "wind (background); 1 to 2 s works as one gust",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (const side of [-0.6, 0.6]) {
        const off = random() * TAU;
        const gust = (t) => 0.5 + 0.35 * Math.sin(TAU * 0.31 * t + off) + 0.15 * Math.sin(TAU * 0.83 * t + off * 0.6);
        bus.add(shape(bandpass(noise(secs, random), (t) => (330 + 420 * gust(t)) * pitch, 2.2), (t) => 0.12 + 0.88 * gust(t) ** 1.6), 0, 1.4, side);
        bus.add(lowpass(brown(secs, random), 240), 0, 0.6, side);
      }
      return { buf: bus, hit: 0 };
    },
  },
  fire: {
    level: "bed", secs: 4, range: [1, 60], bed: true, about: "fire burning (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      bus.add(lowpass(brown(secs, random), 520 * pitch), 0, 1.2, 0);
      for (const side of [-0.5, 0.5]) bus.add(splinters(secs, 14, random, { low: 900, high: 4800 }), 0, 0.9, side);
      return { buf: bus, hit: 0 };
    },
  },
  thunder: {
    level: "strong", secs: 3, range: [1.5, 6], about: "thunder",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let i = 0; i < 6; i++) {
        const t = i === 0 ? 0 : between(random, 0.1, secs * 0.6);
        place(out, shape(lowpass(noise(secs - t, random), (k) => (140 + 2600 * Math.exp((-k / SR) * (i === 0 ? 9 : 14))) * pitch), (x) => Math.min(1, x * 60) * Math.exp(-x * (3.4 / secs) * 1.6)), t, i === 0 ? 1.3 : between(random, 0.35, 0.8));
      }
      return { buf: shape(out, (t) => clamp01((secs - t) / (secs * 0.3))), hit: 0 };
    },
  },
  footsteps: {
    level: "small", secs: 2, range: [0.5, 12], about: "one person walking; pitch above 1 is lighter",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let t = 0, i = 0; t < secs - 0.15; t += between(random, 0.36, 0.4), i++) bus.add(stepSound(random, pitch, 1), t, between(random, 0.75, 1), i % 2 ? 0.15 : -0.15);
      return { buf: bus, hit: 0 };
    },
  },
  running: {
    level: "normal", secs: 2, range: [0.5, 12], about: "a group running on a wooden deck",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let p = 0; p < 14; p++) {
        const pan = between(random, -0.8, 0.8);
        for (let t = random() * 0.24; t < secs - 0.15; t += between(random, 0.2, 0.25)) bus.add(stepSound(random, pitch * 0.85, 0.6), t, between(random, 0.2, 0.45), pan);
      }
      return { buf: bus, hit: 0 };
    },
  },
  march: {
    level: "normal", secs: 2, range: [1, 20], about: "soldiers marching in step",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let t = 0; t < secs - 0.2; t += 0.5) {
        for (let p = 0; p < 16; p++) bus.add(stepSound(random, pitch * between(random, 0.8, 1.05), 0.8), t + random() * 0.025, 0.24, between(random, -0.8, 0.8));
      }
      return { buf: bus, hit: 0 };
    },
  },
  gallop: {
    level: "normal", secs: 1.6, range: [0.6, 10], about: "a horse galloping",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let t = 0; t < secs - 0.4; t += 0.44) {
        for (const [d, hz, gain] of [[0, 430, 0.8], [0.11, 520, 0.7], [0.2, 390, 1]]) {
          const f = hz * pitch * between(random, 0.95, 1.05);
          bus.add(struck(0.14, [[f, 0.6, 46], [f * 2.3, 0.4, 60]], random, { click: 0.5, clickHz: 2600 }), t + d, gain, between(random, -0.2, 0.2));
        }
      }
      return { buf: bus, hit: 0 };
    },
  },
  bell: {
    level: "normal", secs: 3, range: [1, 6], about: "church or ship bell, one strike",
    make: ({ random, secs, pitch }) => ({ buf: fadeEdges(struck(secs, BELL.map(([r, g, d]) => [440 * r * pitch, g * 0.5, d * 1.3]), random, { click: 0.5, clickHz: 5000 }), 0.001, 0.5), hit: 0 }),
  },
  ding: {
    level: "small", secs: 1, range: [0.4, 2], about: "small bright bell: an idea, a right answer",
    make: ({ random, secs, pitch }) => ({ buf: fadeEdges(struck(secs, [[1568 * pitch, 0.5, 5], [3136 * pitch, 0.2, 8], [4460 * pitch, 0.12, 12]], random, { click: 0.15, clickHz: 8000 }), 0.001, 0.2), hit: 0 }),
  },
  chime: {
    level: "small", secs: 1.6, range: [0.8, 3], about: "quick magic glissando",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      [0, 2, 4, 7, 9, 12, 14, 16].forEach((semi, i) => place(out, struck(secs - i * 0.055, [[1046 * 2 ** (semi / 12) * pitch, 0.4, 5], [2093 * 2 ** (semi / 12) * pitch, 0.15, 9]], random, { click: 0.05 }), i * 0.055, 0.6));
      return { buf: fadeEdges(out, 0.001, 0.2), hit: 0 };
    },
  },
  coin: {
    level: "small", secs: 0.7, range: [0.4, 1.5], about: "coins, money",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (const [at, hz] of [[0, 2960], [0.07, 3950], [0.16, 3400]]) {
        const f = hz * pitch * between(random, 0.97, 1.03);
        place(out, struck(secs - at, [[f, 0.4, 13], [f * 1.53, 0.25, 18], [f * 2.1, 0.15, 24]], random, { click: 0.4, clickHz: 9000 }), at, 0.8);
      }
      return { buf: out, hit: 0 };
    },
  },
  tick: {
    level: "small", secs: 2, range: [0.3, 30], about: "clock ticking, two a second",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0, i = 0; t < secs - 0.08; t += 0.5, i++) place(out, struck(0.09, [[(i % 2 ? 1900 : 2500) * pitch, 0.5, 80], [(i % 2 ? 3900 : 4700) * pitch, 0.3, 110]], random, { click: 0.6, clickHz: 7000 }), t, 1);
      return { buf: out, hit: 0 };
    },
  },
  spark: {
    level: "small", secs: 0.4, range: [0.2, 1], about: "a spark or a match: one short electric snap",
    make: ({ random, secs }) => ({ buf: place(shape(highpass(noise(secs, random), 3200), (t) => Math.exp(-t * 34)), splinters(secs, 90, random, { low: 2200, high: 7500, envelope: (t) => Math.exp(-t * 9) }), 0, 1.6), hit: 0 }),
  },
  electric: {
    level: "normal", secs: 1, range: [0.3, 6], about: "electric buzz with arcs",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      let ph = 0;
      let gate = 1;
      for (let i = 0; i < out.length; i++) {
        if (i % 1200 === 0) gate = between(random, 0.25, 1);
        ph = (ph + (100 * pitch) / SR) % 1;
        out[i] = (ph < 0.5 ? 1 : -1) * gate * 0.4 + (random() * 2 - 1) * 0.15 * gate;
      }
      highpass(out, 700);
      place(out, splinters(secs, 60, random, { low: 2000, high: 7000 }), 0, 1.2);
      return { buf: fadeEdges(out, 0.01, 0.04), hit: 0 };
    },
  },
  drum_roll: {
    level: "normal", secs: 2, range: [0.8, 6], about: "snare roll growing; the frame is where it ends",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0; t < secs - 0.04; t += 0.045 + between(random, -0.003, 0.003)) {
        const hit = shape(bandpass(noise(0.09, random), 2300 * pitch, 0.5), (x) => Math.exp(-x * 42));
        place(hit, sweep(0.06, () => 190 * pitch, (x) => 0.5 * Math.exp(-x * 50)), 0, 1);
        place(out, hit, t, (0.25 + 0.75 * (t / secs) ** 1.5) * between(random, 0.8, 1));
      }
      return { buf: out, hit: secs };
    },
  },
  fail: {
    level: "normal", secs: 1.8, range: [1, 3], about: "sad two-note brass: it didn't work",
    make: ({ secs, pitch }) => {
      const out = silence(secs);
      const note = (hz, len, bend) => {
        const v = silence(len);
        for (let k = 1; k <= 12; k++) place(v, sweep(len, (t) => hz * k * pitch * (1 - bend * clamp01(t / len) ** 2) * (1 + 0.012 * Math.sin(TAU * 5.5 * t) * clamp01(t * 3)), () => 0.5 / k ** 1.15), 0, 1);
        return fadeEdges(lowpass(v, 1900), 0.04, 0.1);
      };
      place(out, note(233, secs * 0.3, 0), 0, 1);
      place(out, note(220, secs * 0.65, 0.12), secs * 0.33, 1);
      return { buf: out, hit: 0 };
    },
  },
  laugh: {
    level: "normal", secs: 1.8, range: [1, 5], about: "a group laughing at someone",
    make: ({ random, secs, pitch }) => ({ buf: group(secs, 7, random, () => oneLaugh(secs, random, pitch)), hit: 0 }),
  },
  gasp: {
    level: "small", secs: 0.8, range: [0.5, 1.5], about: "a crowd gasping",
    make: ({ random, secs, pitch }) => ({
      buf: group(secs, 8, random, () => {
        const start = random() * 0.06;
        const len = between(random, 0.28, 0.4);
        const air = bandpass(noise(secs, random), (t) => (900 + 1500 * clamp01((t - start) / len)) * pitch, 2);
        shape(air, (t) => (t < start || t > start + len ? 0 : Math.sin(Math.PI * clamp01((t - start) / len)) ** 0.8));
        const oh = throat(secs, { f0: (t) => 230 * pitch * (1.2 + 0.5 * clamp01((t - start) / len)), amp: (t) => (t < start || t > start + len ? 0 : 0.25 * Math.sin(Math.PI * clamp01((t - start) / len))), breath: () => 0, vowel: "o", size: between(random, 1, 1.2) }, random);
        return place(air, oh, 0, 0.5);
      }),
      hit: 0.05,
    }),
  },
  cheer: {
    level: "normal", secs: 2.5, range: [1.2, 8], about: "a crowd cheering and clapping",
    make: ({ random, secs, pitch }) => {
      const bus = group(secs, 12, random, () => oneShout(secs, random, pitch, random() < 0.6 ? "e" : "a"));
      claps(secs, 16, random).mixInto(bus, 0.9);
      return { buf: bus, hit: 0 };
    },
  },
  boo: {
    level: "normal", secs: 2, range: [1, 5], about: "a crowd booing",
    make: ({ random, secs, pitch }) => ({ buf: group(secs, 11, random, () => oneShout(secs, random, pitch * 0.55, "u")), hit: 0 }),
  },
  applause: {
    level: "normal", secs: 3, range: [1, 10], about: "applause",
    make: ({ random, secs }) => ({ buf: claps(secs, 34, random), hit: 0 }),
  },
  crowd: {
    level: "bed", secs: 4, range: [1, 60], bed: true, about: "people murmuring (background)",
    make: ({ random, secs, pitch }) => {
      const bus = group(secs, 14, random, () => oneMurmur(secs, random, pitch), 0.9);
      lowpass(bus.l, 2600);
      lowpass(bus.r, 2600);
      return { buf: bus, hit: 0 };
    },
  },
  steps_grass: {
    level: "small", secs: 2, range: [0.5, 12], about: "someone walking on grass",
    make: ({ random, secs, pitch }) => ({ buf: stepsOn("grass", secs, random, pitch), hit: 0 }),
  },
  steps_gravel: {
    level: "small", secs: 2, range: [0.5, 12], about: "someone walking on gravel",
    make: ({ random, secs, pitch }) => ({ buf: stepsOn("gravel", secs, random, pitch), hit: 0 }),
  },
  steps_wood: {
    level: "small", secs: 2, range: [0.5, 12], about: "someone walking on a wooden floor",
    make: ({ random, secs, pitch }) => ({ buf: stepsOn("wood", secs, random, pitch), hit: 0 }),
  },
  steps_snow: {
    level: "small", secs: 2, range: [0.5, 12], about: "someone walking on snow",
    make: ({ random, secs, pitch }) => ({ buf: stepsOn("snow", secs, random, pitch), hit: 0 }),
  },
  steps_water: {
    level: "small", secs: 2, range: [0.5, 12], about: "someone walking through puddles",
    make: ({ random, secs, pitch }) => ({ buf: stepsOn("water", secs, random, pitch), hit: 0 }),
  },
  door_open: {
    level: "normal", secs: 1.6, range: [0.8, 4], about: "an old door opening, with its latch and creak",
    make: ({ random, secs, pitch }) => {
      const out = struck(0.12, [[2400 * pitch, 0.4, 60], [3700 * pitch, 0.3, 80]], random, { click: 0.6, clickHz: 5000 });
      const all = place(silence(secs), out, 0, 0.8);
      place(all, shape(creaking(secs - 0.15, random, pitch * 0.8, 22, 46), (t) => Math.sin(Math.PI * clamp01(t / (secs - 0.15))) ** 0.5), 0.15, 0.5);
      return { buf: all, hit: 0 };
    },
  },
  door_close: {
    level: "normal", secs: 0.8, range: [0.4, 1.5], about: "a door shutting",
    make: ({ random, secs, pitch }) => {
      const out = struck(secs, [[95 * pitch, 1, 12], [210 * pitch, 0.5, 18], [480 * pitch, 0.25, 26]], random, { click: 0.4, clickHz: 2500 });
      place(out, struck(0.1, [[2600 * pitch, 0.35, 70]], random, { click: 0.4, clickHz: 6000 }), 0.07, 0.6);
      return { buf: out, hit: 0 };
    },
  },
  knock: {
    level: "normal", secs: 1, range: [0.4, 2.5], about: "knocking on a door, three times",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const knocks = Math.max(1, Math.min(5, Math.round(secs / 0.3)));
      for (let i = 0; i < knocks; i++) place(out, struck(0.25, [[180 * pitch, 0.9, 30], [430 * pitch, 0.5, 40], [1100 * pitch, 0.2, 60]], random, { click: 0.5, clickHz: 3500 }), 0.02 + i * 0.22, between(random, 0.8, 1));
      return { buf: out, hit: 0.02 };
    },
  },
  paper: {
    level: "small", secs: 0.6, range: [0.3, 3], about: "a page turned, or paper handled",
    make: ({ random, secs, pitch }) => {
      const out = shape(bandpass(noise(secs, random), (t) => (1200 + 3600 * Math.sin(Math.PI * clamp01(t / secs))) * pitch, 0.9), (t) => Math.sin(Math.PI * clamp01(t / secs)) ** 0.8);
      place(out, splinters(secs, 60, random, { low: 2000, high: 7000, envelope: (t) => Math.sin(Math.PI * clamp01(t / secs)) }), 0, 0.5);
      return { buf: out, hit: secs * 0.4 };
    },
  },
  typewriter: {
    level: "small", secs: 2, range: [0.5, 10], about: "an old typewriter, with its bell at the end of the line",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const stop = secs > 1.2 ? secs - 0.8 : secs;
      for (let t = 0.03; t < stop - 0.06; t += between(random, 0.07, 0.17)) place(out, struck(0.06, [[between(random, 1700, 2600) * pitch, 0.5, 90], [between(random, 3200, 4400) * pitch, 0.3, 120]], random, { click: 0.9, clickHz: 6000, clickDecay: 500 }), t, between(random, 0.6, 1));
      if (secs > 1.2) {
        place(out, struck(0.7, BELL.map(([k, g, d]) => [k * 2100 * pitch, g, d * 6]), random, { click: 0.1 }), stop, 0.35);
        place(out, shape(bandpass(noise(0.35, random), 900 * pitch, 2), (t) => Math.sin(Math.PI * clamp01(t / 0.35))), stop + 0.25, 0.4);
      }
      return { buf: out, hit: 0 };
    },
  },
  camera: {
    level: "small", secs: 0.5, range: [0.3, 1], about: "an old camera's shutter",
    make: ({ random, secs, pitch }) => {
      const out = struck(secs, [[1900 * pitch, 0.4, 90]], random, { click: 1, clickHz: 5000, clickDecay: 400 });
      place(out, struck(0.12, [[1300 * pitch, 0.3, 80]], random, { click: 0.8, clickHz: 4000, clickDecay: 300 }), 0.07, 0.8);
      place(out, shape(bandpass(noise(0.2, random), 2600 * pitch, 3), (t) => Math.sin(Math.PI * clamp01(t / 0.2)) * 0.5), 0.12, 0.3);
      return { buf: out, hit: 0 };
    },
  },
  car: {
    level: "normal", secs: 3, range: [1, 20], about: "an old car's engine running",
    make: ({ random, secs, pitch }) => {
      const rpm = (t) => (26 + 6 * Math.sin(TAU * 0.4 * t)) * pitch;
      const out = lowpass(saw(secs, (t) => rpm(t) * (1 + 0.04 * (random() - 0.5)), (t) => 0.6 + 0.4 * Math.abs(Math.sin(TAU * rpm(t) * t * 0.25))), 600);
      place(out, shape(bandpass(noise(secs, random), 180 * pitch, 1.5), () => 0.6), 0, 1);
      for (let t = 0.3; t < secs; t += between(random, 0.6, 1.8)) place(out, shape(lowpass(noise(0.05, random), 1200), (x) => Math.exp(-x * 60)), t, between(random, 0.3, 0.8));
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.5);
      return { buf: shape(out, (t) => Math.min(1, t * 4) * clamp01((secs - t) * 4)), hit: 0 };
    },
  },
  horn: {
    level: "normal", secs: 0.7, range: [0.3, 2], about: "an old car horn",
    make: ({ random, secs, pitch }) => {
      const env = (t) => Math.min(1, t * 60) * clamp01((secs - t) * 20);
      const out = saw(secs, (t) => 370 * pitch * (1 + 0.08 * clamp01(t * 6)), env);
      place(out, saw(secs, (t) => 466 * pitch * (1 + 0.08 * clamp01(t * 6)), env), 0, 0.8);
      bandpass(out, 900 * pitch, 0.8);
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 2.5);
      void random;
      return { buf: out, hit: 0 };
    },
  },
  train: {
    level: "normal", secs: 4, range: [1.5, 20], about: "a steam train going, with its whistle",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0.02, i = 0; t < secs - 0.2; i++) {
        place(out, shape(bandpass(noise(0.18, random), (i % 2 ? 1400 : 900) * pitch, 1.2), (x) => Math.min(1, x * 80) * Math.exp(-x * 16)), t, i % 4 === 0 ? 1 : 0.6);
        t += 0.15 / pitch;
      }
      const whistle = secs * 0.4;
      for (const hz of [587, 740]) place(out, sweep(whistle, (t) => hz * pitch * (1 - 0.03 * Math.exp(-t * 8)), (t) => Math.min(1, t * 8) * clamp01((whistle - t) * 4) * 0.35), 0.3, 1);
      place(out, shape(bandpass(noise(whistle, random), 650 * pitch, 6), (t) => Math.min(1, t * 8) * clamp01((whistle - t) * 4) * 0.25), 0.3, 1);
      return { buf: out, hit: 0.3 };
    },
  },
  cloth: {
    level: "small", secs: 0.6, range: [0.3, 2], about: "clothes rustling as someone moves",
    make: ({ random, secs, pitch }) => ({ buf: shape(bandpass(noise(secs, random), (t) => (1800 + 1800 * Math.sin(TAU * 1.3 * t)) * pitch, 1.2), (t) => Math.sin(Math.PI * clamp01(t / secs)) ** 1.3), hit: secs * 0.4 }),
  },
  breath: {
    level: "small", secs: 1.6, range: [0.6, 4], about: "a deep breath in and out (tired, relieved, nervous)",
    make: ({ random, secs, pitch }) => {
      const half = secs / 2;
      const out = shape(bandpass(noise(secs, random), (t) => (t < half ? 900 + 900 * (t / half) : 1500 - 700 * ((t - half) / half)) * pitch, 1.4), (t) => (t < half ? Math.sin((Math.PI * t) / half) ** 1.2 * 0.7 : Math.sin((Math.PI * (t - half)) / half) ** 0.8));
      return { buf: out, hit: half };
    },
  },
  surprise: {
    level: "strong", secs: 1.2, range: [0.6, 3], about: "a sudden orchestra stab for a shock or a reveal",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const env = (t) => Math.min(1, t * 300) * Math.exp(-t * (3 / secs));
      for (const [hz, g] of [[110, 1], [130.8, 0.7], [164.8, 0.6], [220, 0.5], [261.6, 0.4], [329.6, 0.3]]) place(out, lowpass(saw(secs, () => hz * pitch * between(random, 0.997, 1.003), env), 3200), 0, g * 0.5);
      place(out, shape(highpass(noise(secs, random), 3000), (t) => Math.min(1, t * 400) * Math.exp(-t * 3)), 0, 0.3);
      place(out, sweep(0.4, (t) => (50 + 80 * Math.exp(-t * 20)) * pitch, (t) => Math.exp(-t * 8)), 0, 0.9);
      return { buf: out, hit: 0 };
    },
  },
  suspense: {
    level: "bed", secs: 6, range: [2, 60], bed: true, about: "a low, uneasy drone that grows (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      const grow = (t) => 0.35 + 0.65 * clamp01(t / secs);
      for (const [hz, side] of [[55, -0.3], [58.3, 0.3], [82.4, 0], [87.3, 0.4]]) bus.add(sweep(secs, (t) => hz * pitch * (1 + 0.004 * Math.sin(TAU * 0.13 * t + side)), (t) => grow(t) * (0.8 + 0.2 * Math.sin(TAU * 0.5 * t + hz))), 0, 0.5, side);
      bus.add(sweep(secs, (t) => 1760 * pitch * (1 + 0.01 * Math.sin(TAU * 4 * t)), (t) => 0.05 * grow(t) ** 2), 0, 1, 0.5);
      bus.add(lowpass(brown(secs, random), 120), 0, 0.8, 0);
      return { buf: bus, hit: 0 };
    },
  },
  birds: {
    level: "bed", secs: 6, range: [2, 60], bed: true, about: "birds singing in a garden or a wood (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let i = 0; i < 4; i++) bus.add(song(secs, random, pitch * between(random, 0.8, 1.25)), 0, between(random, 0.25, 0.6), between(random, -0.9, 0.9));
      return { buf: bus, hit: 0 };
    },
  },
  crickets: {
    level: "bed", secs: 6, range: [2, 60], bed: true, about: "crickets at night (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (let i = 0; i < 6; i++) bus.add(crickets(secs, random, pitch), 0, between(random, 0.15, 0.4), between(random, -0.9, 0.9));
      return { buf: bus, hit: 0 };
    },
  },
  sea: {
    level: "bed", secs: 8, range: [2, 60], bed: true, about: "waves on a beach (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (const side of [-0.6, 0.6]) {
        const off = random() * TAU;
        const wave = (t) => Math.max(0, Math.sin(TAU * 0.13 * t + off)) ** 3;
        bus.add(shape(lowpass(noise(secs, random), (i) => (500 + 3500 * wave(i / SR)) * pitch), (t) => 0.15 + 0.85 * wave(t)), 0, 0.8, side);
        bus.add(shape(lowpass(brown(secs, random), 300), (t) => 0.4 + 0.6 * wave(t)), 0, 1.2, side);
      }
      return { buf: bus, hit: 0 };
    },
  },
  leaves: {
    level: "bed", secs: 5, range: [1, 60], bed: true, about: "wind in the leaves of trees (background)",
    make: ({ random, secs, pitch }) => {
      const bus = new Bus(count(secs));
      for (const side of [-0.7, 0.7]) {
        const off = random() * TAU;
        const gust = (t) => 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(TAU * 0.27 * t + off)) ** 2;
        bus.add(shape(bandpass(noise(secs, random), 2600 * pitch, 0.7), gust), 0, 0.6, side);
        bus.add(splinters(secs, 90, random, { low: 2000, high: 6500, envelope: gust }), 0, 0.3, side);
      }
      return { buf: bus, hit: 0 };
    },
  },
  bark: {
    level: "normal", secs: 0.7, range: [0.25, 3], about: "a dog barking (pitch above 1 is a small dog)",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const n = Math.max(1, Math.round(secs / 0.33));
      for (let i = 0; i < n; i++) {
        const len = between(random, 0.15, 0.22);
        const f = between(random, 420, 520) * pitch;
        place(out, call(len, random, { f0: (t) => f * (1.15 - 0.4 * clamp01(t / len)), vowel: random() < 0.5 ? "a" : "o", size: 0.8 * Math.sqrt(pitch), breath: 0.45, rasp: 0.5, attack: 300 }), 0.01 + i * 0.3, between(random, 0.85, 1));
      }
      return { buf: out, hit: 0.02 };
    },
  },
  meow: {
    level: "normal", secs: 0.8, range: [0.4, 2], about: "a cat meowing",
    make: ({ random, secs, pitch }) => {
      const f = between(random, 540, 640) * pitch;
      const v = glide(secs, random, { f0: (t) => f * (0.85 + 0.45 * Math.sin(Math.PI * clamp01(t / secs) ** 0.7)), from: "e", to: "u", size: 1.35, breath: 0.12 });
      return { buf: v, hit: secs * 0.3 };
    },
  },
  purr: {
    level: "small", secs: 3, range: [1, 20], about: "a cat purring",
    make: ({ random, secs, pitch }) => {
      const out = shape(lowpass(noise(secs, random), 700 * pitch), (t) => (0.5 + 0.5 * Math.sin(TAU * 26 * pitch * t)) ** 2 * (0.55 + 0.45 * Math.sin(TAU * 0.4 * t) ** 2));
      return { buf: out, hit: 0 };
    },
  },
  quack: {
    level: "normal", secs: 0.6, range: [0.2, 3], about: "a duck quacking",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const n = Math.max(1, Math.round(secs / 0.28));
      for (let i = 0; i < n; i++) {
        const len = between(random, 0.16, 0.22);
        const f = between(random, 260, 300) * pitch;
        const q = call(len, random, { f0: (t) => f * (1.1 - 0.3 * clamp01(t / len)), vowel: "a", size: 1.35, breath: 0.25, rasp: 0.8, attack: 400 });
        place(out, highpass(q, 500), 0.01 + i * 0.26, i === n - 1 ? 0.8 : 1);
      }
      return { buf: out, hit: 0.02 };
    },
  },
  cluck: {
    level: "small", secs: 1.2, range: [0.4, 4], about: "a hen clucking",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      let t = 0.02;
      while (t < secs - 0.25) {
        const last = t > secs - 0.5;
        const len = last ? 0.3 : between(random, 0.06, 0.09);
        const f = between(random, 380, 460) * pitch;
        place(out, call(len, random, { f0: (x) => f * (last ? 1 + 0.5 * Math.sin(Math.PI * clamp01(x / len)) : 1), vowel: last ? "a" : "o", size: 1.2, breath: 0.2, rasp: 0.4, attack: 500 }), t, 1);
        t += len + (last ? 1 : between(random, 0.08, 0.16));
      }
      return { buf: out, hit: 0.02 };
    },
  },
  crow: {
    level: "normal", secs: 1.8, range: [1.4, 3], about: "a rooster crowing at dawn",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const parts = [[0.12, 520, "o"], [0.12, 640, "o"], [0.16, 760, "a"], [secs - 0.62, 660, "u"]];
      let t = 0.02;
      for (const [len, hz, vowel] of parts) {
        const tail = len > 0.3;
        place(out, call(len, random, { f0: (x) => hz * pitch * (tail ? 1.08 - 0.18 * clamp01(x / len) + 0.02 * Math.sin(TAU * 6 * x) : 1), vowel, size: 1.25, breath: 0.3, rasp: 0.55, attack: 200 }), t, 1);
        t += len + 0.04;
      }
      return { buf: out, hit: 0.02 };
    },
  },
  peep: {
    level: "small", secs: 0.8, range: [0.2, 4], about: "chicks peeping",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      for (let t = 0.02; t < secs - 0.12; t += between(random, 0.14, 0.3)) {
        const hz = between(random, 3300, 4200) * pitch;
        place(out, sweep(0.1, (x) => hz * (1.1 - 0.35 * x / 0.1), (x) => Math.sin(Math.PI * clamp01(x / 0.1)) ** 1.2), t, between(random, 0.6, 1));
      }
      return { buf: out, hit: 0.02 };
    },
  },
  honk: {
    level: "normal", secs: 0.7, range: [0.3, 3], about: "a goose honking",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const n = Math.max(1, Math.round(secs / 0.32));
      for (let i = 0; i < n; i++) {
        const len = between(random, 0.2, 0.26);
        place(out, call(len, random, { f0: (t) => 330 * pitch * (1 + 0.15 * Math.sin(Math.PI * clamp01(t / len))), vowel: "a", size: 1.1, breath: 0.2, rasp: 0.9, attack: 250 }), 0.01 + i * 0.3, 1);
      }
      return { buf: out, hit: 0.02 };
    },
  },
  hoot: {
    level: "small", secs: 1.6, range: [0.6, 4], about: "an owl hooting at night",
    make: ({ random, secs, pitch }) => {
      const out = silence(secs);
      const notes = [[0, 0.35], [0.55, 0.16], [0.78, 0.4]];
      for (const [at, len] of notes) {
        if (at + len > secs) break;
        place(out, sweep(len, (t) => 390 * pitch * (1 - 0.06 * clamp01(t / len)), (t) => Math.sin(Math.PI * clamp01(t / len)) ** 0.8), at + 0.02, 1);
        place(out, shape(bandpass(noise(len, random), 390 * pitch, 4), (t) => Math.sin(Math.PI * clamp01(t / len)) * 0.4), at + 0.02, 1);
      }
      return { buf: out, hit: 0.02 };
    },
  },
  squawk: {
    level: "normal", secs: 0.5, range: [0.25, 2], about: "a parrot squawking",
    make: ({ random, secs, pitch }) => {
      const v = call(secs, random, { f0: (t) => 900 * pitch * (1 + 0.3 * Math.sin(Math.PI * clamp01(t / secs))), vowel: "a", size: 1.6, breath: 0.5, rasp: 1, attack: 300 });
      return { buf: highpass(v, 700), hit: 0.02 };
    },
  },
  tweet: {
    level: "small", secs: 1.2, range: [0.3, 6], about: "one small bird singing near",
    make: ({ random, secs, pitch }) => ({ buf: song(secs, random, pitch), hit: 0.03 }),
  },
};

export const SFX_NAMES = Object.keys(SFX);

/** A short sound's loudness: its loudest 0.4 s, which is what BS.1770 calls momentary. */
export function momentaryMax(bus) {
  const block = count(0.4);
  const padded = new Bus(Math.max(bus.length, block));
  padded.l.set(bus.l);
  padded.r.set(bus.r);
  let best = -70;
  const hop = count(0.1);
  for (let s = 0; s + block <= padded.length; s += hop) {
    const win = new Bus(block);
    win.l.set(padded.l.subarray(s, s + block));
    win.r.set(padded.r.subarray(s, s + block));
    best = Math.max(best, measureLufs(win));
  }
  return best;
}

function peakOf(bus) {
  let p = 0;
  for (let i = 0; i < bus.length; i++) p = Math.max(p, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
  return p;
}

/** Cuts the silent tail, so a clip on the timeline is as long as the sound. */
function trimTail(bus, floor) {
  let end = bus.length;
  while (end > count(0.1) && Math.abs(bus.l[end - 1]) < floor && Math.abs(bus.r[end - 1]) < floor) end--;
  const out = new Bus(end);
  out.l.set(bus.l.subarray(0, end));
  out.r.set(bus.r.subarray(0, end));
  return out;
}

/** The length an effect will have for what was asked: its own by default, within what makes sense. */
export function effectSecs(kind, secs) {
  const def = SFX[kind];
  if (!def) throw new Error(`Unknown sound "${kind}". Use one of: ${SFX_NAMES.join(", ")}.`);
  if (secs === undefined || secs === null) return def.secs;
  if (!(secs > 0)) throw new Error(`seconds must be a positive number, got ${secs}.`);
  return Math.max(def.range[0], Math.min(def.range[1], secs));
}

/** Renders one effect: a leveled stereo bus and the second of its hit. */
export function renderSfx({ kind, secs, pitch = 1, seed = 1 }) {
  const length = effectSecs(kind, secs);
  if (!(pitch >= 0.25 && pitch <= 4)) throw new Error("pitch must be between 0.25 and 4.");
  const def = SFX[kind];
  // The name is part of the seed, so two kinds with the same seed don't share their noise.
  let h = 2166136261 ^ seed;
  for (const ch of kind) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const { buf, hit } = def.make({ random: seededRandom(h), secs: length, pitch });
  let dry = buf;
  if (!(buf instanceof Bus)) {
    dry = new Bus(buf.length);
    dry.add(buf, 0, Math.SQRT2, 0);
  }
  // A decay that isn't quite over when the buffer ends would click.
  if (!def.bed) for (const ch of [dry.l, dry.r]) fadeEdges(ch, 0, Math.min(0.04, length / 6));
  const [room, wet] = ROOMS[def.level];
  let out = dry;
  if (room > 0) {
    out = new Bus(dry.length + count(room * 0.8));
    out.l.set(dry.l);
    out.r.set(dry.r);
    const send = new Bus(out.length);
    send.l.set(dry.l);
    send.r.set(dry.r);
    reverb(send, room).mixInto(out, wet);
  } else {
    // A bed starts and ends softly: it is cut wherever the scene changes.
    for (const ch of [out.l, out.r]) fadeEdges(ch, Math.min(0.25, length / 4), Math.min(0.4, length / 4));
  }
  for (const ch of [out.l, out.r]) highpass(ch, 30);
  const gain = 10 ** ((LEVELS[def.level] - momentaryMax(out)) / 20);
  // Never above -3 dBFS: a short click would need more peak than the mix has to reach its level.
  const g = Math.min(gain, 10 ** (-3 / 20) / (peakOf(out) + 1e-9));
  for (let i = 0; i < out.length; i++) {
    out.l[i] *= g;
    out.r[i] *= g;
  }
  const trimmed = def.bed ? out : trimTail(out, 10 ** (-62 / 20));
  if (!def.bed) for (const ch of [trimmed.l, trimmed.r]) fadeEdges(ch, 0, Math.min(0.02, trimmed.length / SR / 4));
  return { bus: trimmed, hitSecs: Math.round(Math.min(hit, trimmed.length / SR) * 1000) / 1000 };
}
