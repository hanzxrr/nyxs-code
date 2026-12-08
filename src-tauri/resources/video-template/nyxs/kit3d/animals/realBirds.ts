// Birds as they are seen, for the "real" look: the colours and markings of each kind over the same shapes.
// Points are those of a songbird of length 1 (`build` in Bird.tsx): the head about y 0.575, z 0.175.
import type { Vec3 } from "../math";
import type { BirdKind, Look } from "./Bird";
import { hexRgb } from "./mesh";
import { mix, noise, step } from "./species";

type Rgb = [number, number, number];
const ABS = Math.abs;

/** A house sparrow (male): grey crown, chestnut behind the eye, black bib, streaked back, pale cheeks. */
const sparrow = (p: Vec3, c: Rgb, n: Vec3): Rgb => {
  let out = c;
  const bib = step(p[2], 0.16, 0.2) * step(p[1], 0.43, 0.47) * step(p[1], 0.56, 0.53) * step(ABS(p[0]), 0.07, 0.045);
  out = mix(out, hexRgb("#1d1917"), bib);
  const nape = step(p[1], 0.53, 0.57) * step(p[2], 0.2, 0.15) * step(ABS(p[0]), 0.03, 0.06);
  out = mix(out, hexRgb("#7a4626"), nape * 0.9);
  const back = step(p[1], 0.43, 0.47) * step(p[2], 0.13, 0.08) * step(n[1], 0.05, 0.35);
  const streak = Math.sin(p[0] * 150 + noise(p[0] * 30, p[1] * 30, p[2] * 30) * 2.4);
  out = mix(out, hexRgb("#2b1f17"), back * step(streak, 0.25, 0.6));
  out = mix(out, hexRgb("#c39a68"), back * step(-streak, 0.45, 0.8) * 0.8);
  return out;
};

/** A pigeon's neck shines green and purple. */
const pigeon = (p: Vec3, c: Rgb, n: Vec3): Rgb => {
  const neck = step(p[1], 0.44, 0.48) * step(p[1], 0.6, 0.55) * step(p[2], 0.04, 0.09);
  const shine = 0.5 + 0.5 * Math.sin(n[0] * 3 + n[1] * 2 + p[1] * 40);
  return mix(c, mix(hexRgb("#3f7a5a"), hexRgb("#6a4a7a"), shine), neck * 0.75);
};

/** A tawny owl: streaks down the breast and a pale disc round each eye. */
const owl = (p: Vec3, c: Rgb, n: Vec3): Rgb => (n[2] > 0.2 && p[1] < 0.5 ? mix(c, hexRgb("#4a3220"), Math.sin(p[1] * 140 + Math.sin(p[0] * 60) * 2) > 0.75 ? 0.55 : 0) : c);

/** What changes in each kind for the real look. */
export const REAL_LOOKS: Record<BirdKind, Partial<Look>> = {
  sparrow: { top: "#7d5a3a", head: "#76716b", face: "#b9b2a6", breast: "#aaa49a", belly: "#cdc6ba", wing: "#7a5434", tips: "#3a2a1e", tail: "#5a4330", beak: "#2f2a28", legs: "#b08a72", iris: "#160f0c", coverts: "#d9d2c4", coat: sparrow, edge: 0.35 },
  robin: { top: "#76664f", head: "#76664f", face: "#cf6a30", breast: "#cf6a30", belly: "#e4ded2", wing: "#6c5c46", tips: "#4a3f32", tail: "#655744", beak: "#2c2826", legs: "#8a6c5a", iris: "#140e0b", edge: -0.15 },
  bluebird: { top: "#3b6eb0", head: "#3a6db0", breast: "#c0763f", belly: "#e8e2d8", wing: "#3468a8", tips: "#1f3d66", tail: "#2f5b95", beak: "#2a2726", legs: "#3d3634", iris: "#140e0b", edge: -0.2 },
  pigeon: { top: "#7f8692", belly: "#8b929d", breast: "#76737f", head: "#646b77", wing: "#8d949e", tips: "#34373d", tail: "#6b717c", beak: "#3c393b", legs: "#b4545a", iris: "#d0661f", secondaries: "#2c2e33", coverts: "#2f3136", coat: pigeon, edge: -0.2 },
  crow: { top: "#1c1d22", belly: "#202126", breast: "#1e1f24", head: "#1b1c21", wing: "#1a1b20", tips: "#131418", tail: "#16171b", beak: "#151517", legs: "#1d1c1e", iris: "#120d0b", edge: 0.08 },
  gull: { top: "#ecebe7", belly: "#f3f2ee", breast: "#f3f2ee", head: "#f3f2ee", wing: "#a9b1ba", tips: "#1f2226", tail: "#efeeea", beak: "#e0ac34", legs: "#e3b08a", iris: "#e2c552", edge: -0.08 },
  hen: { top: "#7c3a1d", belly: "#6a3019", breast: "#84401f", head: "#8d4a24", wing: "#77381c", tips: "#36190e", tail: "#1f1714", combColor: "#c42a24", beak: "#d9b35e", legs: "#d8aa48", iris: "#c9852a", edge: -0.3 },
  rooster: { top: "#7a2818", belly: "#1f1b1d", breast: "#211c1e", head: "#c4752c", wing: "#86301c", tips: "#17312b", tail: "#121a19", combColor: "#c42624", beak: "#d9b35e", legs: "#d8aa48", iris: "#d0902c", secondaries: "#1d3a33", edge: -0.3 },
  chick: { top: "#ecd067", belly: "#f3e08c", breast: "#f0da7c", head: "#efd46c", wing: "#e2c25a", tips: "#d8b44c", tail: "#e2c25a", beak: "#e0a24a", legs: "#e0a24a", iris: "#120d0b" },
  duck: { top: "#8b8b86", belly: "#c6c4bd", breast: "#603424", head: "#1e5a33", wing: "#7d776c", tips: "#3b3a3a", tail: "#1e1f23", beak: "#c9b43c", legs: "#e0802a", iris: "#1e130e", ring: "#f0eee8", secondaries: "#33407a", edge: -0.15 },
  "white duck": { top: "#efece4", belly: "#f5f3ed", breast: "#f2efe8", head: "#f2efe8", wing: "#e9e6de", tips: "#ddd9d0", tail: "#edeae2", beak: "#eb9a2e", legs: "#eb8c2c", iris: "#1e130e", edge: -0.08 },
  duckling: { top: "#d9b84a", belly: "#efd97e", breast: "#ebd36e", head: "#e2c24e", wing: "#cfa83c", tips: "#b8902e", tail: "#cfa83c", beak: "#d88a3a", legs: "#d8843a", iris: "#120d0b" },
  goose: { top: "#e8e7e1", belly: "#f2f1ec", breast: "#efeee8", head: "#efeee8", wing: "#dad9d2", tips: "#c4c2ba", tail: "#e2e1da", beak: "#ec952a", legs: "#ec8c2c", iris: "#2a4f86", edge: -0.1 },
  owl: { top: "#7a5a3c", belly: "#cfb48e", breast: "#c2a47c", head: "#816244", wing: "#73543a", tips: "#463424", tail: "#664b32", beak: "#c8bfae", legs: "#cdbb9c", iris: "#e8901c", face: "#b9997a", coat: owl, edge: 0.2 },
  parrot: { top: "#c4221f", belly: "#be2421", breast: "#c6211f", head: "#cc2521", wing: "#2a5db6", tips: "#1d3c8c", tail: "#b9221f", beak: "#2a2626", legs: "#4a4246", iris: "#efe3c0", face: "#f1ebe2", coverts: "#e3b52a", edge: -0.12 },
};
