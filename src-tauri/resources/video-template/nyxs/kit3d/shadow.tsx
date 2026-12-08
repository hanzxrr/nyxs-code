// The soft patch under whatever touches the ground: characters, animals, birds, props.
import React from "react";
import * as THREE from "three";
import type { Vec3 } from "./math";
import { NO_INK } from "./pipeline";

let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.45, "rgba(255,255,255,0.75)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** The soft dark patch under something that touches the ground. */
export const ContactShadow: React.FC<{ position: Vec3; size?: number; strength?: number; /** Degrees: under a thin card that looks that way. */ turn?: number }> = ({ position, size = 0.5, strength = 0.5, turn }) => (
  <mesh position={[position[0], position[1] + 0.012, position[2]]} rotation={[-Math.PI / 2, 0, ((turn ?? 0) * Math.PI) / 180]} layers={NO_INK} renderOrder={2}>
    <planeGeometry args={[size * 2, size * (turn === undefined ? 1.3 : 0.5)]} />
    <meshBasicMaterial
      map={blobTexture()} color="#1c1038" transparent opacity={strength} depthWrite={false}
      polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4}
    />
  </mesh>
);
