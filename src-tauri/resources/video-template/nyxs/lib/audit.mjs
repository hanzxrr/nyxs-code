// Faults a program can find in a drawn short: from what the 3D kit notes of each character
// (kit3d/audit.ts), from the pictures themselves and from the timeline. Pure functions: review.mjs feeds
// them, src/lib/video/__tests__/videoAudit.test.ts checks them.
//
// A finding: { code, severity: "high"|"medium"|"low", from, to, what }. Frames are inclusive.

const SEVERITIES = ["high", "medium", "low"];

/** Frames that belong together, with gaps of up to `gap`. */
export function spans(frames, gap = 2) {
  const out = [];
  for (const f of [...new Set(frames)].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && f - last[1] <= gap + 1) last[1] = f;
    else out.push([f, f]);
  }
  return out;
}

/** What each caption shows and when, as the engine pages them (engine/captions.tsx). */
export function captionPages(clip, fps) {
  const pages = [];
  let page = null;
  let words = 0;
  const limit = clip.mode === "line" ? 2400 : 1200;
  for (const c of [...clip.captions].sort((a, b) => a.startMs - b.startMs)) {
    if (!page || (!clip.maxWords && c.startMs - page.startMs > limit)) pages.push((page = { text: "", startMs: c.startMs, endMs: c.endMs }));
    page.text = `${page.text} ${c.text.trim()}`.trim();
    page.endMs = c.endMs;
    words += c.text.trim().split(/\s+/).length;
    if (clip.maxWords && (words >= clip.maxWords || /[.!?…]["'”’)]*$/.test(c.text.trim()))) {
      page = null;
      words = 0;
    }
  }
  const frame = (ms) => clip.from + Math.round((ms / 1000) * fps);
  return pages.map((p, i) => ({
    text: p.text,
    from: frame(p.startMs),
    /** The last word's end. */
    said: frame(p.endMs),
    /** It stays until the next one. */
    to: Math.min(clip.from + clip.durationInFrames, frame(i + 1 < pages.length ? pages[i + 1].startMs : p.endMs)),
  }));
}

/** The caption's box in the picture, 0..1. Letters are taken as 0.6 of their size wide. */
export function captionBox(clip, page, comp) {
  const size = clip.style?.fontSize ?? 64;
  const x = clip.transform?.x ?? comp.width / 2;
  const y = clip.transform?.y ?? comp.height / 2;
  const scale = clip.transform?.scale ?? 1;
  const max = clip.style?.maxWidth ?? comp.width;
  const wide = page.text.length * size * 0.6;
  const lines = Math.max(1, Math.ceil(wide / max));
  const w = Math.min(wide, max) * scale;
  const h = lines * size * (clip.style?.lineHeight ?? 1.2) * scale;
  return [(x - w / 2) / comp.width, (y - h / 2) / comp.height, (x + w / 2) / comp.width, (y + h / 2) / comp.height];
}

const overlap = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
};
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const pct = (v) => `${Math.round(v * 100)} %`;
const midX = (n) => (n.head[0] + n.head[2]) / 2;
const midY = (n) => (n.head[1] + n.head[3]) / 2;
const who = (n) => {
  const where = `head at ${pct(midX(n))} from the left, ${pct(midY(n))} from the top`;
  return n.n ? `${n.n} (${where})` : `a character (${where})`;
};

const headWide = (n) => n.head[2] - n.head[0];
/** A main character's head is big enough to be looked at, and not small next to the biggest one. */
const isMain = (n, people) => headWide(n) >= 0.11 && headWide(n) >= 0.6 * Math.max(...people.map(([, o]) => headWide(o)));

/** Notes by frame and character. They come in any order, and the last one wins: a frame may be drawn twice. */
function byFrameOf(notes) {
  const byFrame = new Map();
  for (const n of notes) {
    if (!byFrame.has(n.f)) byFrame.set(n.f, new Map());
    const frame = byFrame.get(n.f);
    const same = frame.get(n.id);
    // Two with the same design and seed in one picture are told apart by their place.
    const twin = same && Math.hypot(same.at[0] - n.at[0], same.at[2] - n.at[2]) > 0.3;
    frame.set(twin ? `${n.id}:${Math.round(n.at[0] * 2)}` : n.id, n);
  }
  return byFrame;
}

/** What the kit's notes tell of the characters. `captions` are pages with their box. */
export function characterFindings(notes, { captions = [], shots = [] } = {}) {
  const byFrame = byFrameOf(notes);
  const frames = [...byFrame.keys()].sort((a, b) => a - b);
  const shotOf = (f, n) => shots.find((x) => f >= x.from && f < x.to)?.from ?? n.s;
  /** Same fault of the same character in a shot. */
  const faults = new Map();
  const note = (code, severity, id, n, f, what, least = 1) => {
    const key = `${code}|${id}|${shotOf(f, n)}`;
    if (!faults.has(key)) faults.set(key, { code, severity, least, frames: [], what });
    faults.get(key).frames.push(f);
  };

  for (const f of frames) {
    const people = [...byFrame.get(f)];
    const page = captions.find((c) => f >= c.from && f < c.to);
    for (const [id, n] of people) {
      const inside = midX(n) > 0 && midX(n) < 1 && n.head[3] > 0.02 && n.head[1] < 0.98;
      if (!inside || n.back) continue;
      if (isMain(n, people)) inPicture(id, n, f, people, page, note);
      const before = byFrame.get(f - 1)?.get(id);
      if (!before || before.s !== n.s || before.back) continue;
      moving(id, n, before, f, note);
      if (n.size > 0.12) armJump(id, n, f, byFrame, note);
    }
  }
  comingAndGoing(byFrame, frames, note);

  const found = [];
  for (const e of faults.values()) {
    for (const [from, to] of spans(e.frames)) if (to - from + 1 >= e.least) found.push({ code: e.code, severity: e.severity, from, to, what: e.what });
  }
  for (const s of shots) {
    if (s.to - s.from < 30) continue;
    const sizes = frames.filter((f) => f >= s.from && f < s.to).flatMap((f) => [...byFrame.get(f).values()].map((n) => n.size));
    const biggest = Math.max(0, ...sizes);
    if (biggest > 0 && biggest < 0.22) {
      found.push({ code: "small", severity: "low", from: s.from, to: s.to - 1, what: `the biggest character of the shot is ${pct(biggest)} of the picture's height: small on a phone` });
    }
  }
  return merge(found);
}

/** Faults of one picture: cut by its edges, under a caption, behind someone. */
function inPicture(id, n, f, people, page, note) {
  const wide = headWide(n);
  const cut = Math.max(-n.head[0], n.head[2] - 1, 0) / wide;
  if (cut > 0.12) note("head-cut", cut > 0.3 ? "high" : "medium", id, n, f, `the head of ${who(n)} is cut by the side of the picture`, 4);
  if (n.head[1] < -0.005) note("head-cut-top", "low", id, n, f, `the top of the head of ${who(n)} is out of the picture`, 4);
  for (const [x, y, r, shown] of n.hands) {
    // Only the sides: a close-up leaves the hands below on purpose.
    const edge = (x < r * 0.9 && x > -r) || (x > 1 - r * 0.9 && x < 1 + r);
    if (edge && y > 0 && y < 1 && shown > 0.3) note("hand-cut", "medium", id, n, f, `a hand of ${who(n)} is cut by the side of the picture`, 3);
  }
  if (page && overlap(page.box, n.head) / (area(n.head) || 1) > 0.08) note("caption-over-face", "high", id, n, f, `the caption "${page.text}" is over the face of ${who(n)}`);
  let hidden = 0;
  for (const [, o] of people) if (o !== n && o.d < n.d - 0.15) hidden = Math.max(hidden, overlap(o.head, n.head) / (area(n.head) || 1));
  if (hidden > 0.45) note("face-hidden", "medium", id, n, f, `the face of ${who(n)} is behind another head`, 8);
}

/** How far a hand went since the frame before, in units of the drawing, or null. */
function handTravel(byFrame, id, f, i) {
  const n = byFrame.get(f)?.get(id);
  const before = byFrame.get(f - 1)?.get(id);
  return n && before && n.s === before.s ? Math.hypot(n.body[i] - before.body[i], n.body[i + 1] - before.body[i + 1]) : null;
}

/** A hand that goes much further in one frame than in the frames around it. A run is fast, but evenly so. */
function armJump(id, n, f, byFrame, note) {
  for (const i of [0, 2]) {
    const jump = handTravel(byFrame, id, f, i);
    const before = handTravel(byFrame, id, f - 1, i);
    const after = handTravel(byFrame, id, f + 1, i);
    // At the edge of a shot there is nothing to compare with.
    if (jump === null || before === null || after === null) continue;
    const around = Math.max(before, after);
    if (jump > 130 && jump > around * 2.2) note("arm-jump", jump > 300 ? "high" : "medium", id, n, f, `an arm of ${who(n)} jumps from one frame to the next`);
  }
}

/** Faults between two frames. */
function moving(id, n, before, f, note) {
  const gone = Math.hypot(n.at[0] - before.at[0], n.at[2] - before.at[2]);
  const stepping = Math.abs(n.legs[0] - before.legs[0]) + Math.abs(n.legs[1] - before.legs[1]) > 0.4;
  const onGround = Math.abs(n.at[1] - before.at[1]) < 0.004 && n.at[1] < 0.05;
  if (gone > 0.012 && gone < 0.6 && !stepping && onGround && n.sit < 0.2 && n.size > 0.12 && n.foot[1] < 1) note("feet-slide", "medium", id, n, f, `${who(n)} moves over the ground without walking`, 4);
  if (gone > 0.6 && n.size > 0.06) note("body-jump", "high", id, n, f, `${who(n)} is ${Math.round(gone * 10) / 10} m away from where it was one frame before`);
}

/** Who appears or vanishes in the middle of a shot, in full view. */
function comingAndGoing(byFrame, frames, note) {
  const inView = (n) => n.head[0] > 0.03 && n.head[2] < 0.97 && n.head[1] > 0 && n.head[3] < 1 && n.size > 0.07;
  // Swapped in the same place it is the same person, in other clothes or with another pose.
  const near = (people, n) => [...people.values()].some((o) => Math.hypot(midX(o) - midX(n), midY(o) - midY(n)) < 0.06);
  const sameWorld = (people, n) => [...people.values()].some((o) => o.s === n.s);
  for (const f of frames) {
    const last = byFrame.get(f - 1);
    const next = byFrame.get(f + 1);
    for (const [id, n] of byFrame.get(f)) {
      if (!inView(n)) continue;
      if (last && sameWorld(last, n) && !last.has(id) && !near(last, n)) note("appears", "high", id, n, f, `${who(n)} appears from one frame to the next`);
      if (next && sameWorld(next, n) && !next.has(id) && !near(next, n)) note("vanishes", "high", id, n, f, `${who(n)} vanishes from one frame to the next`);
    }
  }
}

/** The same fault in the same frames, of several characters, is told once. */
function merge(found) {
  const out = [];
  for (const x of found) {
    const same = out.find((o) => o.code === x.code && o.from <= x.to && x.from <= o.to);
    if (same) {
      same.from = Math.min(same.from, x.from);
      same.to = Math.max(same.to, x.to);
      same.more = (same.more ?? 0) + 1;
    } else out.push({ ...x });
  }
  return out;
}

const difference = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
};

/** How different two pictures' tones are, 0 the same .. 1: a camera that shakes moves the tones, and a stray frame changes them. */
function toneChange(a, b) {
  const bins = new Array(16).fill(0);
  for (let i = 0; i < a.length; i++) {
    bins[a[i] >> 4]++;
    bins[b[i] >> 4]--;
  }
  return bins.reduce((sum, v) => sum + Math.abs(v), 0) / (2 * a.length);
}

/**
 * What the pictures tell: grey copies of one size, of the frames from `first` on. `cuts` are the first
 * frames of the shots, where a change is meant.
 */
export function pictureFindings(pictures, { first = 0, cuts = [], frozen = 12 } = {}) {
  const found = [];
  const total = pictures.length;
  const cut = new Set(cuts);
  const changes = pictures.map((p, i) => (i ? difference(p, pictures[i - 1]) : 0));
  const dark = [];
  const flat = [];
  const flash = [];
  pictures.forEach((p, i) => {
    const mean = p.reduce((a, b) => a + b, 0) / p.length;
    const spread = Math.sqrt(p.reduce((a, b) => a + (b - mean) ** 2, 0) / p.length);
    if (mean < 8) dark.push(first + i);
    else if (spread < 4) flat.push(first + i);
    // Different from both neighbours, which are alike: one frame that doesn't belong.
    if (i > 0 && i + 1 < total && changes[i] > 14 && changes[i + 1] > 14 && toneChange(p, pictures[i - 1]) > 0.2 && difference(pictures[i - 1], pictures[i + 1]) < Math.min(changes[i], changes[i + 1]) * 0.35) flash.push(first + i);
  });
  for (const [from, to] of spans(dark, 0)) found.push({ code: "black", severity: "high", from, to, what: "black picture" });
  for (const [from, to] of spans(flat, 0)) found.push({ code: "empty", severity: "high", from, to, what: "a picture of one plain color" });
  for (const f of flash) if (!cut.has(f) && !cut.has(f + 1)) found.push({ code: "flash", severity: "high", from: f, to: f, what: "one frame that doesn't look like its neighbours" });
  let start = 0;
  for (let i = 1; i <= total; i++) {
    if (i < total && changes[i] < 0.02) continue;
    if (i - start >= frozen) found.push({ code: "frozen", severity: "medium", from: first + start, to: first + i - 1, what: `nothing moves for ${i - start} frames` });
    start = i;
  }
  if (cuts.length) {
    for (let i = 1; i < total; i++) {
      const f = first + i;
      const usual = Math.max(6, ...[-2, -1, 1, 2].map((k) => changes[i + k] ?? 0));
      if (changes[i] > 30 && changes[i] > usual * 3 && !cut.has(f) && !flash.includes(f) && !flash.includes(f - 1)) {
        found.push({ code: "cut-inside", severity: "low", from: f, to: f, what: "the whole picture changes inside a shot" });
      }
    }
  }
  return found;
}

const volumeAt = (v, frame) => {
  if (typeof v === "number") return v;
  const keys = v?.keyframes ?? [];
  if (!keys.length) return 1;
  if (frame <= keys[0].frame) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    if (frame > keys[i].frame) continue;
    const t = (frame - keys[i - 1].frame) / Math.max(1, keys[i].frame - keys[i - 1].frame);
    return keys[i - 1].value + (keys[i].value - keys[i - 1].value) * t;
  }
  return keys.at(-1).value;
};

const ASK = "The user may have put them there: ask before moving them";

/** What the timeline and the shot list tell: captions, music, pace, repetition. */
export function editFindings({ comp, shots = [], cuts = shots.map((s) => s.from) }) {
  const found = [];
  const end = comp.durationInFrames;
  const low = (code, from, to, what) => found.push({ code, severity: "low", from, to, what });
  const tracks = (comp.tracks ?? []).filter((t) => !t.hidden);
  const clips = tracks.flatMap((t) => t.clips ?? []);
  for (const clip of clips) {
    const last = clip.from + clip.durationInFrames - 1;
    if (clip.type === "captions" && comp.height > comp.width) {
      const x = clip.transform?.x ?? comp.width / 2;
      const off = Math.round(x - comp.width / 2);
      if (Math.abs(off) > 8) low("captions-off-center", clip.from, last, `the captions are ${Math.abs(off)} px ${off > 0 ? "right" : "left"} of the center. ${ASK}`);
      const pages = captionPages(clip, comp.fps);
      const bottom = Math.max(0, ...pages.map((p) => captionBox(clip, p, comp)[3]));
      if (bottom > 0.79) low("captions-low", clip.from, last, `the captions' lower edge is at ${pct(bottom)} of the height: under 79 % the app's title and buttons can cover them. ${ASK}`);
      for (const p of pages) {
        const cut = cuts.find((c) => c > p.said && c < p.to);
        if (cut !== undefined && p.to - cut > 6) low("caption-left", cut, p.to - 1, `"${p.text}" stays ${p.to - cut} frames into the next shot`);
      }
    }
    if (clip.type === "audio" && clip.volume?.keyframes && last >= end - 2) {
      const half = Math.round(comp.fps / 2);
      const before = volumeAt(clip.volume, Math.max(0, clip.durationInFrames - 1 - half));
      const after = volumeAt(clip.volume, clip.durationInFrames - 1);
      if (after > before * 1.3 + 0.02) found.push({ code: "sound-rises", severity: "medium", from: end - half, to: end - 1, what: `"${clip.name ?? clip.id}" gets louder at the very end (${pct(before)} to ${pct(after)})` });
    }
  }
  if (shots.length > 2) {
    const secs = (s) => (s.to - s.from) / comp.fps;
    const total = shots.reduce((a, s) => a + secs(s), 0);
    for (const s of shots) if (secs(s) < 1) low("short-shot", s.from, s.to - 1, `shot ${s.n ?? "?"} lasts ${secs(s).toFixed(1)} s`);
    if ((60 / total) * shots.length > 28) low("many-shots", 0, end - 1, `${shots.length} shots in ${Math.round(total)} s: a short usually has 15 to 25 a minute`);
    const places = new Map();
    for (const s of shots) if (s.place) places.set(s.place, [...(places.get(s.place) ?? []), s]);
    for (const [place, here] of places) {
      const share = here.reduce((a, s) => a + secs(s), 0) / total;
      if (places.size > 1 && share > 0.4) low("same-place", 0, end - 1, `"${place}" is on screen ${pct(share)} of the time (${here.length} shots): vary its side, light or framing`);
    }
  }
  const effects = clips.filter((c) => c.type === "audio" && /^sfx-/.test(c.id)).length;
  if ((effects * 60 * comp.fps) / end > 45) low("many-sounds", 0, end - 1, `${effects} sound effects: a short usually has 15 to 30 a minute`);
  return found;
}

/** Where the camera cuts inside a shot, the characters of the other side didn't appear or vanish. */
export function withoutCuts(found) {
  const cuts = new Set(found.filter((x) => x.code === "cut-inside").map((x) => x.from));
  return found.filter((x) => !(x.code === "appears" && cuts.has(x.from)) && !(x.code === "vanishes" && cuts.has(x.to + 1)));
}

/** Most serious first, then in order. */
export function sortFindings(found) {
  return [...found].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.from - b.from);
}

/**
 * The plan's own issues (kit3d/direct.ts), as each page that mounted a scene logged them: one list
 * without repeats, the worst first. Every tab logs its scenes, so the same issue comes many times.
 */
export function mergePlan(...lists) {
  const seen = new Map();
  for (const issue of lists.flat()) {
    if (!issue || typeof issue.what !== "string" || !SEVERITIES.includes(issue.severity)) continue;
    seen.set(`${issue.code}|${issue.from}|${issue.to}|${issue.what}`, { code: String(issue.code), severity: issue.severity, from: issue.from, to: issue.to, what: issue.what });
  }
  return sortFindings([...seen.values()]);
}

/** A finding about the whole video has no frame to look at. */
const WHOLE = 600;

/** Frames worth looking at, one or two of each finding, the most serious first. */
export function framesToSee(found, limit = 24) {
  const out = new Set();
  for (const x of sortFindings(found)) {
    if (x.to - x.from > WHOLE) continue;
    const frames = x.severity === "high" ? [Math.max(0, x.from - 1), x.from] : [Math.round((x.from + x.to) / 2)];
    for (const f of frames) if (out.size < limit) out.add(f);
  }
  return [...out].sort((a, b) => a - b);
}

/** The codes of the findings a frame belongs to. */
export const codesAt = (found, frame) => [...new Set(found.filter((x) => frame >= x.from - 1 && frame <= x.to && x.to - x.from <= WHOLE).map((x) => x.code))];
