/** Nyxs' own profile avatars: a pixel creature on a dark circle of its hue, over a dithered dot
 *  pattern that is densest at the top left and fades out toward the bottom right. 12 creatures ×
 *  12 hues. An avatar's id is `px-<creature>-<hue index>`; it is drawn as a small SVG image. */

/** Each creature's left half (4 columns, mirrored into 8); `#` is a lit pixel. */
const CREATURES = {
  figure: ["..#.", "..##", "####", "#.##", "...#", "..#.", "..#."],
  mask: ["####", "#..#", "####", ".###", "..#.", "....", "...."],
  crab: ["#...", ".#.#", "####", "##.#", "####", ".#..", "...."],
  cat: ["#...", "##..", "####", "#.##", "####", ".###", "...."],
  rabbit: [".#..", ".#..", ".###", "####", "#.##", "####", ".##."],
  skull: [".###", "####", "#..#", "####", ".#.#", ".###", "...."],
  ghost: [".###", "####", "#.##", "####", "####", "#.#.", "...."],
  bug: ["#..#", ".#.#", ".###", "####", ".###", "#..#", "...."],
  robot: ["...#", ".###", ".#.#", ".###", "####", ".#.#", "...."],
  owl: ["#..#", ".###", "#.##", "####", ".###", "..#.", "...."],
  mushroom: [".###", "####", "#.##", "####", "..##", "..##", "...."],
  alien: ["..#.", "...#", "..##", ".#.#", "####", "#.##", "#.#."],
} as const;

export type AvatarCreature = keyof typeof CREATURES;
export const AVATAR_CREATURES = Object.keys(CREATURES) as AvatarCreature[];

/** [bright, dark] per hue, in the order of the translations' `hues` names. */
export const AVATAR_HUES = [
  ["#F0524F", "#3a1f22"], ["#E76A9B", "#3a1f2c"], ["#9B6BF2", "#2a2140"], ["#F2994A", "#3b2a1c"],
  ["#3FCF8E", "#1b3328"], ["#7C6CF0", "#24213f"], ["#5B8DEF", "#1d2740"], ["#2BC6C1", "#173233"],
  ["#E8C547", "#36301a"], ["#C46BE0", "#311f3a"], ["#4FB3F0", "#1a2c3a"], ["#A3D65C", "#283319"],
] as const;

export interface PixelAvatar {
  id: string;
  creature: AvatarCreature;
  hue: number;
}

/** Every avatar, ordered so that neighbours differ in both creature and hue (12 per row, each
 *  row shifting the hues by 5, which visits every pair once). */
export const PIXEL_AVATARS: PixelAvatar[] = Array.from({ length: AVATAR_CREATURES.length * AVATAR_HUES.length }, (_, i) => {
  const creature = AVATAR_CREATURES[i % AVATAR_CREATURES.length];
  const hue = (i % AVATAR_HUES.length + 5 * Math.floor(i / AVATAR_CREATURES.length)) % AVATAR_HUES.length;
  return { id: `px-${creature}-${hue}`, creature, hue };
});

export function parsePixelAvatar(id: string | undefined): PixelAvatar | null {
  const m = /^px-([a-z]+)-(\d+)$/.exec(id ?? "");
  if (!m || !(m[1] in CREATURES)) return null;
  const hue = Number(m[2]);
  if (hue >= AVATAR_HUES.length) return null;
  return { id: id!, creature: m[1] as AvatarCreature, hue };
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const N = 16;

/** The avatar as SVG markup, on a 16×16 grid of cells. */
export function pixelAvatarSvg({ creature, hue }: Pick<PixelAvatar, "creature" | "hue">): string {
  const [fg, bg] = AVATAR_HUES[hue];
  const rows = CREATURES[creature].map((h) => h + [...h].reverse().join(""));
  const top = Math.round((N - rows.length) / 2);
  const lit = new Set<string>();
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === "#") lit.add(`${x + 4},${y + top}`); }));
  // A clear margin around the creature, so it reads at 24 px.
  const nearLit = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (lit.has(`${x + dx},${y + dy}`)) return true;
    return false;
  };
  let cells = "";
  let dots = "";
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) > N / 2 + 0.2) continue;
      if (lit.has(`${x},${y}`)) cells += `M${x} ${y}h1v1h-1z`;
      else if (!nearLit(x, y) && 1.15 - (x + y) / (N * 1.25) > (BAYER[y % 4][x % 4] + 0.5) / 16) dots += `M${x + 0.12} ${y + 0.12}h.76v.76h-.76z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges"><clipPath id="c"><circle cx="8" cy="8" r="8"/></clipPath><g clip-path="url(#c)"><rect width="16" height="16" fill="${bg}"/><path d="${dots}" fill="${fg}" fill-opacity=".55"/><path d="${cells}" fill="${fg}"/></g></svg>`;
}

const urls = new Map<string, string>();

/** The avatar as an image address, made once per avatar. */
export function pixelAvatarUrl(avatar: Pick<PixelAvatar, "id" | "creature" | "hue">): string {
  let url = urls.get(avatar.id);
  if (!url) {
    url = `data:image/svg+xml,${encodeURIComponent(pixelAvatarSvg(avatar))}`;
    urls.set(avatar.id, url);
  }
  return url;
}

/** How an avatar `dx, dy` from the middle of a `w × h` lens is drawn: smaller and fainter toward
 *  the edges, and pulled in toward the middle, so the ones around the choice read largest. */
export function lensAt(dx: number, dy: number, w: number, h: number): { scale: number; x: number; y: number; opacity: number } {
  const r = Math.hypot(dx / (w / 2), dy / (h / 2));
  const scale = Math.max(0.2, 1 - 0.56 * Math.pow(r, 1.6));
  const pull = 0.5 + 0.5 * scale;
  return { scale, x: dx * pull, y: dy * pull, opacity: Math.min(1, Math.max(0, (scale - 0.47) / 0.19)) };
}
