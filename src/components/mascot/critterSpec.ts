import type { MascotEyes, MascotShape } from "@/lib/projects/types";

// From the user's FuzzyCritterFooter design: kept free of three.js so the CSS eyes (eye picker,
// fallback avatar) read the same numbers as the 3D ones.

/** [radius, length, tilt (rad), half spacing] of the two white eye pills */
export const EYES: Record<MascotEyes, [number, number, number, number]> = {
  pills: [0.055, 0.11, 0, 0.13],
  short: [0.04, 0.06, 0, 0.1],
  dashes: [0.038, 0.13, 1.2, 0.15],
  big: [0.068, 0.11, 0, 0.115],
};
export const EYE_LINE: Record<MascotShape, number> = { cloud: 0.05, flower: 0.05, cube: 0.05, triangle: -0.16, bean: 0.02, puff: -0.03 };

export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
