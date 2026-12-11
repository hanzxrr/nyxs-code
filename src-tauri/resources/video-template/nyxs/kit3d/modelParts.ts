// Pieces of a loaded model moved on their own (`Model`'s \`parts\`). Pure three.js, no React: tested in vitest.
import * as THREE from "three";
import type { Vec3 } from "./math";

export type ModelPart = { move?: Vec3; turn?: number; tilt?: readonly [number, number]; hide?: boolean };

export type PartRest = { node: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; visible: boolean; world: THREE.Vector3; worldQuat: THREE.Quaternion; parentInv: THREE.Matrix4; parentQuatInv: THREE.Quaternion };

/** Each named node's place at rest, in the model's place space (metres, before `position`/`turn`). */
export function partsAtRest(holder: THREE.Group): Map<string, PartRest> {
  holder.updateMatrixWorld(true);
  const out = new Map<string, PartRest>();
  holder.traverse((node) => {
    if (!node.name || node === holder || out.has(node.name)) return;
    const parent = node.parent ?? holder;
    out.set(node.name, {
      node,
      pos: node.position.clone(),
      quat: node.quaternion.clone(),
      visible: node.visible,
      world: node.getWorldPosition(new THREE.Vector3()),
      worldQuat: node.getWorldQuaternion(new THREE.Quaternion()),
      parentInv: parent.matrixWorld.clone().invert(),
      parentQuatInv: parent.getWorldQuaternion(new THREE.Quaternion()).invert(),
    });
  });
  return out;
}

function findPart(rest: Map<string, PartRest>, name: string): PartRest {
  const exact = rest.get(name);
  if (exact) return exact;
  const low = name.toLowerCase();
  for (const [n, r] of rest) if (n.toLowerCase().includes(low)) return r;
  throw new Error(`The model has no part "${name}". Its parts: ${[...rest.keys()].slice(0, 80).join(", ")}${rest.size > 80 ? "…" : ""}.`);
}

/** Puts every part where `parts` says on this frame, and the others back at rest. */
export function poseParts(rest: Map<string, PartRest>, parts: Record<string, ModelPart> | undefined): void {
  const posed = new Set<PartRest>();
  for (const [name, part] of Object.entries(parts ?? {})) {
    const r = findPart(rest, name);
    posed.add(r);
    const to = r.world.clone().add(new THREE.Vector3(...(part.move ?? [0, 0, 0])));
    r.node.position.copy(to.applyMatrix4(r.parentInv));
    const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(((part.tilt?.[0] ?? 0) * Math.PI) / 180, ((part.turn ?? 0) * Math.PI) / 180, ((part.tilt?.[1] ?? 0) * Math.PI) / 180, "YXZ"));
    r.node.quaternion.copy(r.parentQuatInv).multiply(spin).multiply(r.worldQuat);
    r.node.visible = part.hide ? false : r.visible;
  }
  for (const r of rest.values()) {
    if (posed.has(r)) continue;
    r.node.position.copy(r.pos);
    r.node.quaternion.copy(r.quat);
    r.node.visible = r.visible;
  }
}
