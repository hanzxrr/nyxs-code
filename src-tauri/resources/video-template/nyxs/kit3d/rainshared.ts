// What the drawn and the real rain share: where no rain falls, and drops scattered once for the graphics card.
import * as THREE from "three";
import { rnd } from "./math";

/** A place where no rain falls: under a roof, a porch or an umbrella. */
export type Dry = { at: readonly [number, number]; size: readonly [number, number]; height: number };
export const MAX_DRY = 4;

export const DRY_GLSL = /* glsl */ `
uniform vec4 dry[${MAX_DRY}];
uniform float dryTop[${MAX_DRY}];
bool sheltered(vec3 p) {
  for (int i = 0; i < ${MAX_DRY}; i++) if (p.y < dryTop[i] && abs(p.x - dry[i].x) < dry[i].z && abs(p.z - dry[i].y) < dry[i].w) return true;
  return false;
}`;

const QUAD = new THREE.PlaneGeometry(1, 1);

export function scattered(n: number, seed: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = QUAD.index;
  g.setAttribute("position", QUAD.attributes.position);
  g.setAttribute("uv", QUAD.attributes.uv);
  const at = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) at[i] = rnd("rain", seed, i);
  g.setAttribute("aDrop", new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  return g;
}
