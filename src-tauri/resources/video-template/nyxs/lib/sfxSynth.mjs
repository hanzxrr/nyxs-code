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
const LEVELS = { strong: -19, normal: -23, small: -26, bed: -32 };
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
