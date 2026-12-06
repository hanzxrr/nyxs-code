import { useId, type CSSProperties } from "react";
import type { ArtifactType } from "@/lib/artifacts/types";

// The crayon drawings of Claude's artifact kinds, ported from its desktop app: each kind's
// strokes are worked out from a seeded random sequence, then roughened by a noise filter so they
// look drawn by hand. They sit faintly behind each "Make something new" tile, and large over a new
// artifact's empty chat.

type Pt = [number, number];
type Stroke = { d: string; width: number; transform?: string };
type Rng = () => number;

function seeded(seed: string): Rng {
  let t = 0;
  for (let i = 0; i < seed.length; i++) t = (t * 31 + seed.charCodeAt(i)) >>> 0;
  return () => {
    t = (t * 1664525 + 1013904223) >>> 0;
    return t / 4294967296;
  };
}

const path = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** A stroke and its echo a little lower and thinner: the crayon's double edge. */
function doubled(pts: Pt[], width: number, drop = 1.5): Stroke[] {
  return [
    { d: path(pts), width },
    { d: path(pts.map(([x, y]) => [x, y + drop])), width: Math.max(1, width - 2) },
  ];
}

const rad = (deg: number) => (deg * Math.PI) / 180;

function rotate(pts: Pt[], deg: number, c: Pt): Pt[] {
  const cos = Math.cos(rad(deg));
  const sin = Math.sin(rad(deg));
  return pts.map(([x, y]) => [c[0] + (x - c[0]) * cos - (y - c[1]) * sin, c[1] + (x - c[0]) * sin + (y - c[1]) * cos]);
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): Pt[] {
  const out: Pt[] = [];
  const corner = (cx: number, cy: number, start: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = start + ((i / 6) * Math.PI) / 2;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(x + w - r, y + r, -Math.PI / 2);
  corner(x + w - r, y + h - r, 0);
  corner(x + r, y + h - r, Math.PI / 2);
  corner(x + r, y + r, Math.PI);
  out.push(out[0]);
  return out;
}

const PLACES: Pt[] = [[0.32, 0.3], [-0.3, 0.28], [0.3, -0.26], [-0.28, -0.28], [0, 0.36]];
const PLACE_SCALE = 1.15;
const placeOf = (i: number) => PLACES[i % PLACES.length];

function placeTransform(i: number): string {
  const [dx, dy] = placeOf(i);
  return `translate(${(115 / 2 + dx * 115).toFixed(1)} ${(40 + dy * 80).toFixed(1)}) scale(${PLACE_SCALE}) translate(${-115 / 2} -40)`;
}

/** Undoes a kind's placement, for strokes drawn in the tile's own coordinates. */
function unplace(i: number): (p: Pt) => Pt {
  const [dx, dy] = placeOf(i);
  return ([x, y]) => [(x - 115 / 2 - dx * 115) / PLACE_SCALE + 115 / 2, (y - 40 - dy * 80) / PLACE_SCALE + 40];
}

const ICON_SCALE = 1.2;
const fromIcon = ([x, y]: Pt): Pt => [(x - (136 - 115 * ICON_SCALE) / 2) / ICON_SCALE, (y - (96 - 80 * ICON_SCALE) / 2) / ICON_SCALE];

const bold = (pts: Pt[]) => doubled(pts, 1.4, 3.12).map((s) => ({ ...s, width: s.width * 2.6 }));
const boldOnce = (pts: Pt[]) => bold(pts).slice(0, 1);

/** A line through `pts` whose corners are rounded by `r`. */
function rounded(pts: Pt[], r: number): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const [cx, cy] = pts[i + 1];
    const ab = Math.hypot(bx - ax, by - ay);
    const bc = Math.hypot(cx - bx, cy - by);
    const f = Math.min(r, ab / 2, bc / 2);
    const p: Pt = [bx - ((bx - ax) / ab) * f, by - ((by - ay) / ab) * f];
    const q: Pt = [bx + ((cx - bx) / bc) * f, by + ((cy - by) / bc) * f];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      out.push([(1 - t) ** 2 * p[0] + 2 * (1 - t) * t * bx + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * (1 - t) * t * by + t * t * q[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function wavy(a: Pt, b: Pt, amp: number, phase: number, n: number): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const nx = -(b[1] - a[1]) / len;
  const ny = (b[0] - a[0]) / len;
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = amp * Math.sin(t * Math.PI * 2.2 + phase);
    out.push([a[0] + (b[0] - a[0]) * t + nx * u, a[1] + (b[1] - a[1]) * t + ny * u]);
  }
  return out;
}

function note(x: number, y: number, w: number, h: number, r: number): Pt[] {
  return rounded([[x + w * 0.45, y - 0.5], [x + w + 2, y + 1], [x + w, y + h], [x - 1, y + h - 1.5], [x, y], [x + w * 0.62, y + 1.5]], r);
}

function slide(x: number, y: number, deg: number, lines: [Pt[], number][]): Stroke[] {
  const c: Pt = [x + 42, y + 27];
  return [...doubled(rotate(roundedRect(x, y, 84, 54, 7), deg, c), 4.5), ...lines.flatMap(([pts, w]) => doubled(rotate(pts, deg, c), w))];
}

const handle = (x: number, y: number): Pt[] => [[x - 7, y - 7], [x + 7, y - 7], [x + 7, y + 7], [x - 7, y + 7], [x - 7, y - 7], [x + 2.8, y - 7]];

/** The pointer at the design's corner. */
function cursor(x: number, y: number): Pt[][] {
  const p = (a: number, b: number): Pt => [x + (a * 4) / 3, y + (b * 4) / 3];
  return [rounded([p(14, 6), p(0, 0), p(10, 31), p(16, 18.5), p(30, 13), p(0, 0), p(4, 12)], 2), [p(5, 5.5), p(10.5, 23), p(12.5, 15), p(21, 12), p(6, 6), p(11.5, 14)]];
}

function curve(a: Pt, b: Pt, bend: number, n: number): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ctrl: Pt = [(a[0] + b[0]) / 2 + ((b[1] - a[1]) / len) * bend * 2, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / len) * bend * 2];
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t * t * b[1]]);
  }
  return out;
}

function arrowHead(line: Pt[], tip: Pt, len: number, spread: number): Pt[] {
  const [ax, ay] = line[line.length - 4];
  const [bx, by] = line[line.length - 1];
  const dir = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  const wing = (s: number): Pt => {
    const a = rad(dir + 180 + s * spread);
    return [tip[0] + len * Math.cos(a), tip[1] + len * Math.sin(a)];
  };
  return [wing(-1), tip, wing(1)];
}

const KINDS: Partial<Record<ArtifactType, { place: number; strokes: (rng: Rng, map: (p: Pt) => Pt) => Stroke[] }>> = {
  document: {
    place: 0,
    strokes: () =>
      ([[60, 4], [34, 21]] as const).flatMap(([len, y]) => {
        const pts: Pt[] = [];
        for (let x = 0; x <= len; x += 0.5) pts.push([x, y - 4 + 8 * Math.abs(Math.sin((x / 9) * Math.PI))]);
        return doubled(pts, 1.4, 1.2).map((s) => ({ ...s, transform: "translate(-14 6) rotate(7) scale(2.6)" }));
      }),
  },
  slides: {
    place: 1,
    strokes: () => [...slide(24, 16, -9, []), ...slide(40, 32, -3, [[[[52, 46], [88, 46]], 6], [[[52, 60], [80, 60]], 3]])],
  },
  design: {
    place: 2,
    strokes: (_rng, map) => {
      const [l, t, r, b] = [18, 15, 116, 79];
      const edges = [wavy([l + 11, t], [r - 11, t], 0.7, 1, 20), wavy([r, t + 11], [r, b - 11], 0.7, 3, 16), wavy([r - 11 - 2, b], [l + 11, b], 0.7, 5, 20), wavy([l, b - 11], [l, t + 11], 0.7, 7, 16)];
      const marks = [handle(l, t), handle(r, t), handle(l, b), ...cursor(r - 3, b - 3)];
      const place = (pts: Pt[]) => rotate(pts, -4, [68, 48]).map(fromIcon).map(map);
      return [...edges.flatMap((e) => bold(place(e))), ...marks.flatMap((m) => boldOnce(place(m)))];
    },
  },
  data: {
    place: 4,
    strokes: (rng) => {
      const out: Stroke[] = [];
      for (let i = 0; i < 5; i++) {
        const x = 12 + i * 23;
        const top = 62 - i * 11 + (rng() - 0.5) * 5;
        out.push(...doubled([[x, 78], [x + (rng() - 0.5), top]], 9));
      }
      return out;
    },
  },
  sheet: {
    place: 8,
    strokes: (rng) => {
      const out: Stroke[] = [];
      for (let i = 0; i < 4; i++) {
        const x = 14 + i * 29;
        out.push(...doubled([[x + (rng() - 0.5) * 2, -4], [x + (rng() - 0.5) * 2, 84]], 4.5));
      }
      for (let i = 0; i < 3; i++) {
        const y = 16 + i * 24;
        out.push(...doubled([[-4, y + (rng() - 0.5) * 2], [119, y + (rng() - 0.5) * 2]], 4.5));
      }
      return out;
    },
  },
  whiteboard: {
    place: 6,
    strokes: (_rng, map) => {
      const arrow = curve([36, 76], [121, 20], -12, 40);
      return [note(-8, 58, 40, 32, 7), arrow, arrowHead(arrow, [122.5, 18.6], 21, 40)].flatMap((pts) => bold(pts.map(fromIcon).map(map)));
    },
  },
};

/** Claude's own name for each kind's drawing. */
const SEED_NAME: Partial<Record<ArtifactType, string>> = { data: "chart" };

interface Art {
  transform: string;
  noiseSeed: number;
  warp: number;
  strokes: Stroke[];
}

const cache = new Map<ArtifactType, Art | null>();

function artOf(type: ArtifactType): Art | null {
  if (cache.has(type)) return cache.get(type)!;
  const kind = KINDS[type];
  const art = kind
    ? {
        transform: placeTransform(kind.place),
        noiseSeed: kind.place * 7 + 3,
        warp: type === "document" ? 1.6 : 2.2,
        strokes: kind.strokes(seeded(`${SEED_NAME[type] ?? type}crayon`), unplace(kind.place)),
      }
    : null;
  cache.set(type, art);
  return art;
}

function CrayonFilter({ id, seed, warp }: { id: string; seed: number; warp: number }) {
  return (
    <filter id={id} x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency={0.9} numOctaves={2} seed={seed} result="noise" />
      <feDisplacementMap in="SourceGraphic" in2="noise" scale={warp} result="warped" />
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 1.75" result="grain" />
      <feComposite in="warped" in2="grain" operator="in" />
    </filter>
  );
}

function Strokes({ art, filter, placed, thin = 1 }: { art: Art; filter: string; placed: boolean; thin?: number }) {
  return (
    <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" filter={`url(#${filter})`} transform={placed ? art.transform : undefined}>
      {art.strokes.map((s, i) => (
        <path key={i} d={s.d} transform={s.transform} strokeWidth={s.width * thin} />
      ))}
    </g>
  );
}

const TILE_MASK: CSSProperties = {
  maskImage: "radial-gradient(ellipse 44% 50% at 50% 50% in srgb, color-mix(in srgb, black 47%, transparent) 36%, black 100%)",
};

/** A tile's faint drawing, placed to one side and fading toward the icon in the middle. */
export function TileCrayon({ type }: { type: ArtifactType }) {
  const id = useId().replace(/:/g, "");
  const art = artOf(type);
  if (!art) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] opacity-[0.12]" style={TILE_MASK}>
      <svg viewBox="0 0 115 80" preserveAspectRatio="xMidYMid slice" className="block h-full w-full">
        <defs>
          <CrayonFilter id={id} seed={art.noiseSeed} warp={art.warp} />
        </defs>
        <Strokes art={art} filter={id} placed />
      </svg>
    </span>
  );
}

/** The kind's drawing on its own, large and in full color, over a soft wash of the kind's hue:
 *  the picture of a new artifact's empty chat. */
export function CrayonIllustration({ type, className, style }: { type: ArtifactType; className?: string; style?: CSSProperties }) {
  const id = useId().replace(/:/g, "");
  const art = artOf(type);
  if (!art) return null;
  return (
    <svg aria-hidden viewBox="-6 -2 127 84" className={className} style={style}>
      <defs>
        <CrayonFilter id={id} seed={art.noiseSeed} warp={art.warp} />
        <filter id={`${id}-wash`} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency={0.9} numOctaves={2} seed={art.noiseSeed} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={6} />
        </filter>
      </defs>
      <g filter={`url(#${id}-wash)`} opacity={0.22}>
        <rect x={14} y={14} width={92} height={56} rx={6} fill="currentColor" transform="rotate(-4 60 42)" />
      </g>
      {/* The design's and the whiteboard's strokes are drawn to sit where the placement puts them
          (they undo it); the others are whole in the box without it. */}
      <Strokes art={art} filter={id} placed={type === "design" || type === "whiteboard"} thin={0.5} />
    </svg>
  );
}
