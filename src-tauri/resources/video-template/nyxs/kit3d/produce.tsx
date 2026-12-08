// Fruit and vegetables for the "real" look, at their real size in metres. Scanned where Poly Haven has
// a scan (CC0: apple, avocado, lime, lemon, Asian pear, bananas, onion, sweet potato, kiwi, pomegranate);
// built here otherwise (orange, tomato, strawberry, grapes, watermelon, pineapple, carrot, lettuce,
// potato, bell pepper, cucumber, broccoli, pumpkin), with skins painted in producegeo.ts. Any piece can be
// cut: `cut="half"` lies with its flesh up, `"halves"` shows both, `"slice"` a round (a watermelon's is
// the half-moon). And the sets a story needs: a fruit bowl, a market crate, a market stall.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadTexture } from "./realism";
import { metreUV } from "./realhome";
import { at, useLoaded, type Place } from "./stage";
import {
  blob, canvasTexture, cut as knife, dots, fbm, fleshMaterial, lathe, leaf, markFruit, mat4, merged, mottle, normalTexture, rand, type Paint,
} from "./producegeo";
import { kitMedia } from "./library";

export type ProduceKind =
  | "apple" | "greenApple" | "pear" | "banana" | "bananas" | "orange" | "lemon" | "lime" | "strawberry" | "grapes" | "greenGrapes"
  | "watermelon" | "pineapple" | "avocado" | "kiwi" | "pomegranate"
  | "tomato" | "carrot" | "lettuce" | "onion" | "potato" | "sweetPotato" | "pepper" | "yellowPepper" | "greenPepper" | "cucumber" | "broccoli" | "pumpkin";

export type Cut = "half" | "halves" | "slice";

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
type Scan = { src: string; node?: string; /** Repaints the scan's colour picture: its light and shade kept, `tint` over them (a green apple from the red one). */ tint?: string };
type Spec = {
  scan?: Scan;
  build?: () => Part[];
  /** Metres along its longest side. */
  size: number;
  /** How it rests: a turn of the parts, in radians. */
  rest?: [number, number, number];
  /** Its cut: the plane's normal, the flesh, the fruit's axis for the flesh's angle, and where its core sits (share of the half sizes). */
  flesh?: { across: "x" | "y" | "z"; paint: Paint; axis?: "y" | "z"; core?: [number, number, number]; pit?: boolean };
};

const MEDIA = "media";
const scanOf = (id: string, node?: string, tint?: string): Scan => ({ src: `${MEDIA}/${id}/${id}.gltf`, node, tint });

// --------------------------------------------------------------------------------------------- skins

const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ roughness: 0.5, ...o });

/** A skin picture wrapped round a blob: `w`×`h` px, u around, v from bottom to top. */
const skin = (paint: Paint, w = 1024, h = 512) => canvasTexture(w, h, paint);

function orangeSkin(base: string, light: string, dark: string, stem: string): Paint {
  return (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, 160, 60, light, dark, 0.35, 3);
    // The stem's scar at the top (v = 1 is the canvas's top row as the texture flips).
    const grad = g.createLinearGradient(0, 0, 0, h * 0.06);
    grad.addColorStop(0, stem);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h * 0.06);
  };
}
const pores = (n: number, r: [number, number]): Paint => (g, w, h) => dots(g, w, h, n, r, "#000000", 7, [0.3, 0.7]);

// ---------------------------------------------------------------------------------------------- flesh

/** Citrus: segments with their membranes and juice sacs, the white pith, the peel. */
const citrus = (flesh: string, juice: string, pith: string, peel: string, segments = 10, pithAt = 0.86): Paint => (g, w, h) => {
  g.fillStyle = flesh;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const x = (0.08 + 0.78 * rand(i, 1)) * w;
    const y = rand(i, 2) * h;
    g.globalAlpha = 0.35 + 0.4 * rand(i, 3);
    g.fillStyle = rand(i, 4) > 0.5 ? juice : flesh;
    g.beginPath();
    g.ellipse(x, y, w * (0.02 + 0.03 * rand(i, 5)), h * (0.003 + 0.003 * rand(i, 6)), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 0.9;
  g.strokeStyle = pith;
  for (let k = 0; k < segments; k++) {
    const y = ((k + 0.5 * rand(k, 9) * 0.2) / segments) * h;
    g.lineWidth = 3 + 2 * rand(k, 8);
    g.beginPath();
    g.moveTo(0.05 * w, y);
    g.lineTo(pithAt * w, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = pith;
  g.fillRect(0, 0, 0.07 * w, h);
  const r = g.createLinearGradient(pithAt * w, 0, w, 0);
  r.addColorStop(0, pith);
  r.addColorStop(0.55, pith);
  r.addColorStop(0.7, peel);
  r.addColorStop(1, peel);
  g.fillStyle = r;
  g.fillRect(pithAt * w, 0, w * (1 - pithAt), h);
};

const ring = (g: CanvasRenderingContext2D, w: number, h: number, from: number, to: number, a: string, b?: string) => {
  const r = g.createLinearGradient(from * w, 0, to * w, 0);
  r.addColorStop(0, a);
  r.addColorStop(1, b ?? a);
  g.fillStyle = r;
  g.fillRect(from * w, 0, (to - from) * w, h);
};

const FLESH: Record<string, Paint> = {
  orange: citrus("#f08a1c", "#ffb04a", "#f7ead0", "#e8740f", 11),
  lemon: citrus("#f3df6c", "#fff0a0", "#f8f3dc", "#efc91a", 9, 0.84),
  lime: citrus("#b9cf5a", "#d8e88a", "#eef2d0", "#3f7a1f", 9, 0.88),
  tomato: (g, w, h) => {
    ring(g, w, h, 0, 1, "#d8321f");
    ring(g, w, h, 0, 0.2, "#e8705c", "#d8321f");
    for (let k = 0; k < 4; k++) {
      const y0 = ((k + 0.12) / 4) * h;
      const y1 = ((k + 0.88) / 4) * h;
      g.fillStyle = "#f07a4c";
      g.globalAlpha = 0.85;
      g.beginPath();
      g.ellipse(0.38 * w, (y0 + y1) / 2, 0.17 * w, (y1 - y0) / 2, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      for (let i = 0; i < 18; i++) {
        g.fillStyle = "#f6e3a6";
        g.beginPath();
        g.ellipse((0.28 + 0.2 * rand(k, i, 1)) * w, y0 + (y1 - y0) * (0.15 + 0.7 * rand(k, i, 2)), 0.018 * w, 0.006 * h, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    ring(g, w, h, 0.93, 1, "#c41f12", "#a8140c");
  },
  avocado: (g, w, h) => {
    ring(g, w, h, 0, 0.3, "#d8d28a", "#e6e48c");
    ring(g, w, h, 0.3, 0.9, "#e3e58a", "#a3c34c");
    ring(g, w, h, 0.9, 0.97, "#a3c34c", "#6f9a32");
    ring(g, w, h, 0.97, 1, "#2a3a19");
  },
  watermelon: (g, w, h) => {
    ring(g, w, h, 0, 0.8, "#e8414a", "#e23a3f");
    mottle(g, w, h, 300, 20, "#f26a6a", "#c92a35", 0.4, 11);
    for (let i = 0; i < 46; i++) {
      g.fillStyle = "#1b120e";
      g.beginPath();
      g.ellipse((0.45 + 0.2 * rand(i, 1)) * w, rand(i, 2) * h, 0.025 * w, 0.008 * h, 0, 0, Math.PI * 2);
      g.fill();
    }
    ring(g, w, h, 0.8, 0.88, "#e86a6a", "#f4dccb");
    ring(g, w, h, 0.88, 0.95, "#eef0cf", "#a7c56a");
    ring(g, w, h, 0.95, 1, "#2f5a22", "#1f3f17");
  },
  apple: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f4edcb", "#f0e4b8");
    for (let k = 0; k < 5; k++) {
      const y = ((k + 0.5) / 5) * h;
      g.fillStyle = "#e7dfb2";
      g.beginPath();
      g.ellipse(0.2 * w, y, 0.12 * w, 0.06 * h, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#4a2a14";
      g.beginPath();
      g.ellipse(0.21 * w, y, 0.05 * w, 0.02 * h, 0, 0, Math.PI * 2);
      g.fill();
    }
    ring(g, w, h, 0.97, 1, "#a3171b");
  },
  greenApple: (g, w, h) => {
    FLESH.apple(g, w, h);
    ring(g, w, h, 0.97, 1, "#6aa53a");
  },
  pear: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f3ecd2");
    dots(g, w, h, 900, [1, 2], "#d9cfa8", 4, [0.4, 0.8]);
    ring(g, w, h, 0, 0.16, "#e9dfb6");
    ring(g, w, h, 0.97, 1, "#b59a45");
  },
  kiwi: (g, w, h) => {
    ring(g, w, h, 0, 1, "#86b53a", "#6f9f2c");
    ring(g, w, h, 0, 0.2, "#f1f0d4", "#dfe8a0");
    g.strokeStyle = "rgba(230,240,190,0.35)";
    for (let i = 0; i < 90; i++) {
      const y = rand(i, 3) * h;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0.2 * w, y);
      g.lineTo(0.95 * w, y);
      g.stroke();
    }
    for (let i = 0; i < 160; i++) {
      g.fillStyle = "#16120c";
      g.beginPath();
      g.ellipse((0.24 + 0.1 * rand(i, 1)) * w, rand(i, 2) * h, 0.03 * w, 0.004 * h, 0, 0, Math.PI * 2);
      g.fill();
    }
    ring(g, w, h, 0.96, 1, "#6b4b2a");
  },
  pomegranate: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f1e0b5");
    for (let i = 0; i < 900; i++) {
      const x = (0.05 + 0.82 * rand(i, 1)) * w;
      const y = rand(i, 2) * h;
      g.fillStyle = rand(i, 3) > 0.3 ? "#b3122a" : "#d2283c";
      g.beginPath();
      g.ellipse(x, y, 0.03 * w, 0.012 * h, 0, 0, Math.PI * 2);
      g.fill();
    }
    ring(g, w, h, 0.9, 1, "#e9d2a0", "#8e2a1c");
  },
  onion: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f2ead4", "#e8dfc0");
    for (let k = 1; k < 9; k++) {
      g.fillStyle = "rgba(190,175,130,0.7)";
      g.fillRect((k / 9) * w, 0, 3, h);
    }
    ring(g, w, h, 0.96, 1, "#b8823e");
  },
  potato: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f2e2a2", "#ecd890");
    g.fillStyle = "rgba(200,180,110,0.5)";
    g.fillRect(0.78 * w, 0, 3, h);
    ring(g, w, h, 0.97, 1, "#9b7448");
  },
  sweetPotato: (g, w, h) => {
    ring(g, w, h, 0, 1, "#f08a3c", "#e8782e");
    ring(g, w, h, 0.96, 1, "#7a3a2a");
  },
  cucumber: (g, w, h) => {
    ring(g, w, h, 0, 1, "#e3ecbc");
    for (let k = 0; k < 3; k++) {
      g.fillStyle = "#cfe0a0";
      g.beginPath();
      g.ellipse(0.2 * w, ((k + 0.5) / 3) * h, 0.17 * w, 0.13 * h, 0, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 6; i++) {
        g.fillStyle = "#f6f1d8";
        g.beginPath();
        g.ellipse((0.14 + 0.14 * rand(k, i, 1)) * w, ((k + 0.25 + 0.5 * rand(k, i, 2)) / 3) * h, 0.03 * w, 0.012 * h, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    ring(g, w, h, 0.9, 0.95, "#c7d98f", "#8fb052");
    ring(g, w, h, 0.95, 1, "#2b4f1f");
  },
};
const fleshTextures = new Map<string, THREE.Texture>();
const fleshPicture = (name: string, paint: Paint) => {
  let t = fleshTextures.get(name);
  if (!t) {
    t = canvasTexture(512, 1024, paint);
    // The angle wraps round at the core: mipmaps would draw a seam there.
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    fleshTextures.set(name, t);
  }
  return t;
};

// --------------------------------------------------------------------------------------------- builds

const leafGreen = () => phys({ color: "#3f6e24", roughness: 0.55, side: THREE.DoubleSide, sheen: 0.4, sheenColor: new THREE.Color("#a9c98a") });
const stemWood = () => phys({ color: "#5a4128", roughness: 0.8 });

function buildOrange(): Part[] {
  const body = blob((d) => d.multiplyScalar(1 + 0.0025 * fbm(d.x * 5, d.y * 5, d.z * 5, 3)).multiply(new THREE.Vector3(1, 0.94, 1)), 128, 96);
  body.scale(0.04, 0.04, 0.04);
  const map = skin(orangeSkin("#ec7a12", "#f7a23a", "#c95a08", "#6b6a2a"));
  const normalMap = normalTexture(512, 512, pores(9000, [0.7, 1.3]), 2.2);
  normalMap.repeat.set(4, 2);
  const calyx = new THREE.CylinderGeometry(0.0055, 0.007, 0.003, 10).translate(0, 0.0376, 0);
  return [
    { geometry: body, material: phys({ map, normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }) },
    { geometry: calyx, material: phys({ color: "#5d5a2a", roughness: 0.7 }) },
  ];
}

function buildTomato(): Part[] {
  const body = blob((d, u, v) => {
    const a = u * Math.PI * 2;
    const lobe = 1 + 0.025 * Math.cos(a * 5) * Math.max(0, v - 0.35) * 1.5;
    const p = d.clone().multiplyScalar(lobe * (1 + 0.004 * fbm(d.x * 5, d.y * 5, d.z * 5, 9)));
    p.y *= 0.8;
    // The shoulders dip round the stem.
    if (d.y > 0.75) p.y -= 0.12 * (d.y - 0.75) * 4 * Math.max(0, 1 - (1 - d.y) * 3);
    return p;
  });
  body.scale(0.035, 0.035, 0.035);
  const map = skin((g, w, h) => {
    g.fillStyle = "#b8190e";
    g.fillRect(0, 0, w, h);
    const top = g.createLinearGradient(0, 0, 0, h * 0.35);
    top.addColorStop(0, "rgba(200,110,30,0.5)");
    top.addColorStop(1, "rgba(226,120,40,0)");
    g.fillStyle = top;
    g.fillRect(0, 0, w, h * 0.35);
    mottle(g, w, h, 80, 50, "#e0402a", "#a5140b", 0.25, 5);
  });
  const sepal = leaf(0.022, 0.006, 0.6, { tip: 0.9 });
  const parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = Array.from({ length: 5 }, (_, i) => ({ g: sepal, m: mat4([0, 0.026, 0], [1.45, (i / 5) * Math.PI * 2, 0]) }));
  parts.push({ g: new THREE.CylinderGeometry(0.0022, 0.003, 0.012, 8), m: mat4([0, 0.031, 0], [0.15, 0, 0]) });
  return [
    { geometry: body, material: phys({ map, roughness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.18 }) },
    { geometry: merged(parts), material: leafGreen() },
  ];
}

function buildStrawberry(): Part[] {
  const body = blob((d) => {
    const t = (d.y + 1) / 2;
    const r = Math.pow(t, 0.55) * (1 - 0.25 * Math.max(0, (t - 0.75) / 0.25) ** 2);
    const p = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(r * Math.sqrt(Math.max(0, 1 - d.y * d.y)) * 1.6 + 1e-4);
    p.y = d.y;
    return p.multiplyScalar(1 + 0.02 * fbm(d.x * 4, d.y * 4, d.z * 4, 5));
  });
  body.scale(0.017, 0.022, 0.017);
  const seeds: Paint = (g, w, h) => {
    for (let r = 0; r < 26; r++)
      for (let c = 0; c < 34; c++) {
        const x = ((c + (r % 2) * 0.5) / 34) * w;
        const y = (r / 26) * h * 0.92 + h * 0.06;
        g.fillStyle = "#000";
        g.globalAlpha = 0.6;
        g.beginPath();
        g.ellipse(x, y, 5, 7, 0, 0, Math.PI * 2);
        g.fill();
      }
    g.globalAlpha = 1;
  };
  const map = skin((g, w, h) => {
    g.fillStyle = "#c4141e";
    g.fillRect(0, 0, w, h);
    const top = g.createLinearGradient(0, 0, 0, h * 0.25);
    top.addColorStop(0, "#f0c2a0");
    top.addColorStop(1, "rgba(196,20,30,0)");
    g.fillStyle = top;
    g.fillRect(0, 0, w, h * 0.25);
    for (let r = 0; r < 26; r++)
      for (let c = 0; c < 34; c++) {
        g.fillStyle = "#e8c23a";
        g.beginPath();
        g.ellipse(((c + (r % 2) * 0.5) / 34) * w, (r / 26) * h * 0.92 + h * 0.06, 2.2, 3.2, 0, 0, Math.PI * 2);
        g.fill();
      }
  });
  const normalMap = normalTexture(1024, 512, seeds, 4);
  const sepal = leaf(0.016, 0.006, 0.35, { tip: 0.8 });
  const parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = Array.from({ length: 9 }, (_, i) => ({ g: sepal, m: mat4([0, 0.0215, 0], [1.5, (i / 9) * Math.PI * 2, 0]) }));
  parts.push({ g: new THREE.CylinderGeometry(0.0012, 0.0016, 0.012, 6), m: mat4([0, 0.027, 0], [0.3, 0, 0]) });
  return [
    { geometry: body, material: phys({ map, normalMap, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }) },
    { geometry: merged(parts), material: leafGreen() },
  ];
}

function buildGrapes(color: string, bloom: string, translucent: number): Part[] {
  const berry = blob((d) => d.clone().multiply(new THREE.Vector3(1, 1.14, 1)), 22, 16);
  const parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  const rows = 11;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const y = -r * 0.0135;
    // Wide shoulders, a narrow tail, a little lopsided.
    const ringR = 0.036 * Math.pow(Math.sin(Math.PI * (0.18 + 0.82 * (1 - t))), 0.8) * (r < 2 ? 0.8 : 1) + 0.003;
    const n = Math.max(1, Math.round((ringR * Math.PI * 2) / 0.0165));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r * 0.9 + 0.3 * rand(r, i, 6);
      const rr = ringR * (0.85 + 0.25 * rand(r, i, 7));
      const s = 0.0088 * (0.85 + 0.3 * rand(r, i, 1));
      parts.push({ g: berry, m: mat4([Math.cos(a) * rr + 0.004 * Math.sin(t * 5), y + 0.005 * (rand(r, i, 2) - 0.5), Math.sin(a) * rr], [rand(r, i, 3) * 0.8, rand(r, i, 4) * 3, rand(r, i, 5) * 0.8], s) });
    }
    if (ringR > 0.014) for (let i = 0; i < 3; i++) parts.push({ g: berry, m: mat4([(rand(r, i, 8) - 0.5) * ringR, y - 0.004, (rand(r, i, 9) - 0.5) * ringR], [0, 0, 0], 0.0088) });
  }
  const stem = lathe([[0.0001, 0], [0.0022, 0], [0.0016, 0.03], [0.0001, 0.031]], 8);
  const twigs = [{ g: stem, m: mat4([0, 0.0, 0], [0, 0, 0.25]) }];
  for (let i = 0; i < 6; i++) twigs.push({ g: stem, m: mat4([0, -0.01 - i * 0.014, 0], [Math.PI / 2 - 0.3, i * 2.1, 0], [0.6, 0.9, 0.6]) });
  return [
    { geometry: merged(parts), material: phys({ color, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.3, sheen: 1, sheenColor: new THREE.Color(bloom), sheenRoughness: 0.5, transmission: translucent, thickness: 0.015, ior: 1.35 }) },
    { geometry: merged(twigs), material: phys({ color: "#6b5a32", roughness: 0.8 }) },
  ];
}

function buildWatermelon(): Part[] {
  const body = blob((d) => d.clone().multiplyScalar(1 + 0.008 * fbm(d.x * 3, d.y * 3, d.z * 3, 2)), 96, 64);
  // Long axis y here; lying along z when it rests.
  body.scale(0.12, 0.165, 0.12);
  const map = skin((g, w, h) => {
    g.fillStyle = "#6f9a3c";
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, 200, 40, "#86ad4a", "#5d8a30", 0.4, 4);
    for (let k = 0; k < 16; k++) {
      g.fillStyle = "#22441a";
      g.beginPath();
      const x0 = (k / 16) * w;
      for (let y = 0; y <= h; y += 8) g.lineTo(x0 + 14 * Math.sin(y * 0.05 + k) + 10 * fbm(k, y * 0.02, 0, 1), y);
      for (let y = h; y >= 0; y -= 8) g.lineTo(x0 + 26 + 14 * Math.sin(y * 0.05 + k + 1) + 10 * fbm(k, y * 0.02, 1, 1), y);
      g.closePath();
      g.fill();
    }
    // The pale field spot it lay on.
    const spot = g.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.12);
    spot.addColorStop(0, "rgba(220,205,120,0.9)");
    spot.addColorStop(1, "rgba(220,205,120,0)");
    g.fillStyle = spot;
    g.fillRect(0, 0, w, h);
  });
  return [{ geometry: body, material: phys({ map, roughness: 0.35, clearcoat: 0.45, clearcoatRoughness: 0.25 }) }];
}

function buildPineapple(): Part[] {
  const body = blob((d) => {
    const p = d.clone();
    const r = Math.sqrt(Math.max(0, 1 - d.y * d.y)) ** 0.55;
    const flat = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(r);
    return new THREE.Vector3(flat.x, p.y, flat.z);
  }, 72, 48);
  body.scale(0.065, 0.1, 0.065);
  const cells = 14;
  const height: Paint = (g, w, h) => {
    for (let r = 0; r < cells * 2; r++)
      for (let c = 0; c < cells; c++) {
        const x = ((c + (r % 2) * 0.5) / cells) * w;
        const y = (r / (cells * 2)) * h;
        const gr = g.createRadialGradient(x, y, 0, x, y, w / cells / 1.3);
        gr.addColorStop(0, "#ffffff");
        gr.addColorStop(1, "#000000");
        g.fillStyle = gr;
        g.beginPath();
        g.ellipse(x, y, w / cells / 1.6, h / (cells * 2) / 0.8, 0, 0, Math.PI * 2);
        g.fill();
      }
  };
  const map = skin((g, w, h) => {
    g.fillStyle = "#6b4a1c";
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < cells * 2; r++)
      for (let c = 0; c < cells; c++) {
        const x = ((c + (r % 2) * 0.5) / cells) * w;
        const y = (r / (cells * 2)) * h;
        const gr = g.createRadialGradient(x, y - 6, 2, x, y, w / cells / 1.4);
        gr.addColorStop(0, "#3c3a1a");
        gr.addColorStop(0.25, rand(r, c, 1) > 0.5 ? "#c99a32" : "#b9a23a");
        gr.addColorStop(0.8, "#8a6a22");
        gr.addColorStop(1, "#5a3e16");
        g.fillStyle = gr;
        g.beginPath();
        g.ellipse(x, y, w / cells / 1.6, h / (cells * 2) / 0.8, 0, 0, Math.PI * 2);
        g.fill();
      }
  }, 1024, 1024);
  const normalMap = normalTexture(512, 512, height, 3);
  const parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  for (let i = 0; i < 46; i++) {
    const k = i / 46;
    // Short stiff leaves inside, longer and opening out round the edge.
    const len = 0.05 + 0.09 * Math.pow(k, 0.7);
    const g = leaf(len, 0.016, 0.12 + 0.35 * k, { tip: 0.45, seed: i, cup: 0.8 });
    parts.push({ g, m: mat4([0, 0.092, 0], [0.05 + 0.85 * k, i * 2.39996, 0]) });
  }
  return [
    { geometry: body, material: phys({ map, normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.6 }) },
    { geometry: merged(parts), material: phys({ color: "#3f6a3a", roughness: 0.45, side: THREE.DoubleSide, sheen: 0.5, sheenColor: new THREE.Color("#a8bfa0") }) },
  ];
}

function buildCarrot(): Part[] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    pts.push([0.0155 * Math.pow(1 - t, 0.75) * (1 + 0.04 * Math.sin(t * 40)), -t * 0.18]);
  }
  pts.unshift([0.0001, 0.001], [0.012, 0.0015]);
  const body = lathe(pts.reverse().map(([r, y]) => [r, y + 0.18]) as [number, number][], 32);
  const map = skin((g, w, h) => {
    g.fillStyle = "#e5671a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 110; i++) {
      g.fillStyle = `rgba(150,60,10,${0.2 + 0.3 * rand(i, 1)})`;
      g.fillRect(0, rand(i, 2) * h, w * (0.1 + 0.4 * rand(i, 3)), 2 + 2 * rand(i, 4));
    }
  });
  const stubs = Array.from({ length: 5 }, (_, i) => ({ g: new THREE.CylinderGeometry(0.0012, 0.0018, 0.03, 6), m: mat4([0.003 * Math.cos(i * 1.3), 0.195, 0.003 * Math.sin(i * 1.3)], [0.2 * Math.cos(i * 2), 0, 0.2 * Math.sin(i * 2)]) }));
  return [
    { geometry: body, material: phys({ map, roughness: 0.55, clearcoat: 0.15 }) },
    { geometry: merged(stubs), material: leafGreen() },
  ];
}

function buildLettuce(): Part[] {
  const inner: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  const outer: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  const n = 18;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    // Inner leaves close over the top; outer ones open and flare, their edges ruffled.
    const r = 0.048 + 0.05 * k;
    const t0 = 0.12 + 0.75 * k * k;
    const g = new THREE.SphereGeometry(r, 26, 18, 0, 2.3 - 0.5 * k, t0, Math.PI - 0.3 - t0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const y = pos.getY(v);
      const z = pos.getZ(v);
      const up = Math.max(0, y / r);
      const flare = 1 + 0.2 * k * up * up;
      const wob = 1 + (0.06 + 0.1 * k) * up ** 2 * Math.sin(Math.atan2(z, x) * (18 + i) + i) + 0.04 * fbm(x * 50, y * 50, z * 50, i);
      pos.setXYZ(v, x * flare * wob, y, z * flare * wob);
    }
    g.computeVertexNormals();
    // Every leaf's free edge near one height: the heart makes the dome, the outer leaves open low round it.
    const yc = Math.max(r * 0.35, 0.1 - r * Math.cos(t0));
    (k < 0.55 ? inner : outer).push({ g, m: mat4([0, yc, 0], [0.12 * k, i * 2.39996, 0]) });
  }
  const veins = (top: string, mid: string, base: string) =>
    canvasTexture(512, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, top);
      gr.addColorStop(0.55, mid);
      gr.addColorStop(1, base);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = "rgba(245,250,220,0.5)";
      for (let i = 0; i < 30; i++) {
        g.lineWidth = 1 + 2.5 * rand(i, 1);
        const x = rand(i, 2) * w;
        g.beginPath();
        g.moveTo(x, h);
        g.quadraticCurveTo(x + (rand(i, 3) - 0.5) * 120, h * 0.5, x + (rand(i, 4) - 0.5) * 200, 0);
        g.stroke();
      }
    });
  const leafy = (map: THREE.Texture) => phys({ map, roughness: 0.48, side: THREE.DoubleSide, sheen: 0.4, sheenColor: new THREE.Color("#eef6d0"), clearcoat: 0.2 });
  // The tight heart the inner leaves close over.
  inner.push({ g: blob((d) => d.clone().multiplyScalar(1 + 0.08 * fbm(d.x * 3, d.y * 3, d.z * 3, 40)), 32, 24), m: mat4([0, 0.055, 0], [0, 0, 0], [0.05, 0.05, 0.05]) });
  return [
    { geometry: merged(inner), material: leafy(veins("#cfe08c", "#bcd67a", "#e8efc4")) },
    { geometry: merged(outer), material: leafy(veins("#5c9433", "#7cad46", "#cfe0a0")) },
  ];
}

function buildPotato(): Part[] {
  const body = blob((d) => d.clone().multiplyScalar(1 + 0.09 * fbm(d.x * 1.6, d.y * 1.6, d.z * 1.6, 21) + 0.015 * fbm(d.x * 8, d.y * 8, d.z * 8, 22)), 64, 40);
  body.scale(0.032, 0.027, 0.044);
  const map = skin((g, w, h) => {
    g.fillStyle = "#b8905c";
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, 160, 50, "#c9a571", "#8f6b40", 0.5, 8);
    dots(g, w, h, 1800, [0.8, 2], "#6b4a28", 9, [0.2, 0.6]);
    dots(g, w, h, 14, [4, 7], "#4a3018", 10, [0.6, 0.9]);
  });
  const normalMap = normalTexture(512, 256, (g, w, h) => dots(g, w, h, 14, [2, 4], "#000", 10, [0.8, 1]), 3);
  return [{ geometry: body, material: phys({ map, normalMap, roughness: 0.85 }) }];
}

function buildPepper(color: string): Part[] {
  const body = blob((d, u) => {
    const a = u * Math.PI * 2;
    const h = d.y;
    // Straight sides (a squared-off cylinder), four creases, four feet, the stem sunk in its shoulders.
    const side = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(h), 3.2)), 1 / 3.2);
    const lobe = 1 + 0.11 * Math.cos(a * 4) - 0.04 * Math.pow(Math.abs(Math.sin(a * 2)), 6);
    const xz = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(side * lobe);
    let y = h * 1.12;
    if (h < -0.55) y -= 0.16 * Math.max(0, Math.cos(a * 4)) * ((-h - 0.55) / 0.45);
    if (h > 0.8) y -= 0.5 * (h - 0.8);
    return new THREE.Vector3(xz.x, y + 0.012 * fbm(d.x * 3, d.y * 3, d.z * 3, 61), xz.z);
  }, 96, 64);
  body.scale(0.04, 0.04, 0.04);
  const map = skin((g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, 60, 70, "#ffffff", "#000000", 0.08, 6);
  });
  const stem = new THREE.CylinderGeometry(0.004, 0.006, 0.025, 10);
  const cap = new THREE.CylinderGeometry(0.011, 0.013, 0.004, 10);
  return [
    { geometry: body, material: phys({ map, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }) },
    { geometry: merged([{ g: stem, m: mat4([0.002, 0.041, 0], [0, 0, -0.2]) }, { g: cap, m: mat4([0, 0.0375, 0]) }]), material: phys({ color: "#4b6a28", roughness: 0.5 }) },
  ];
}

function buildCucumber(): Part[] {
  const body = blob((d) => {
    const p = d.clone();
    p.y *= 1;
    return p.multiplyScalar(1 + 0.01 * fbm(d.x * 6, d.y * 6, d.z * 6, 13));
  }, 48, 64);
  body.scale(0.022, 0.105, 0.022);
  // A light bend.
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + 0.012 * (1 - (pos.getY(i) / 0.105) ** 2));
  body.computeVertexNormals();
  const map = skin((g, w, h) => {
    g.fillStyle = "#2b4f1f";
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 10; k++) {
      g.fillStyle = "rgba(120,150,70,0.35)";
      g.fillRect((k / 10) * w, 0, 12, h);
    }
    const end = g.createLinearGradient(0, 0, 0, h);
    end.addColorStop(0, "rgba(140,170,80,0.5)");
    end.addColorStop(0.15, "rgba(0,0,0,0)");
    end.addColorStop(0.85, "rgba(0,0,0,0)");
    end.addColorStop(1, "rgba(140,170,80,0.4)");
    g.fillStyle = end;
    g.fillRect(0, 0, w, h);
    dots(g, w, h, 500, [1.5, 3], "#d2e0a8", 12, [0.4, 0.8]);
  }, 512, 1024);
  const normalMap = normalTexture(256, 512, (g, w, h) => dots(g, w, h, 300, [1.5, 3], "#fff", 12, [0.6, 1]), 3);
  return [{ geometry: body, material: phys({ map, normalMap, roughness: 0.35, clearcoat: 0.4 }) }];
}

function buildBroccoli(): Part[] {
  const stalk: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [
    { g: lathe([[0.0001, 0], [0.02, 0], [0.019, 0.04], [0.022, 0.07], [0.0001, 0.075]], 20), m: mat4() },
  ];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    stalk.push({ g: new THREE.CylinderGeometry(0.005, 0.008, 0.05, 8), m: mat4([Math.cos(a) * 0.015, 0.08, Math.sin(a) * 0.015], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]) });
  }
  const floret = blob((d) => d.clone().multiplyScalar(1 + 0.12 * fbm(d.x * 4, d.y * 4, d.z * 4, 31)), 20, 14);
  const heads: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  for (let i = 0; i < 70; i++) {
    const t = Math.acos(1 - 0.9 * rand(i, 1));
    const a = i * 2.39996;
    const R = 0.055;
    const p: [number, number, number] = [Math.sin(t) * Math.cos(a) * R, 0.08 + Math.cos(t) * R * 0.8, Math.sin(t) * Math.sin(a) * R];
    heads.push({ g: floret, m: mat4(p, [0, a, 0], [0.016 + 0.006 * rand(i, 2), 0.012 + 0.004 * rand(i, 3), 0.016 + 0.006 * rand(i, 2)]) });
  }
  const grain = normalTexture(256, 256, (g, w, h) => dots(g, w, h, 2400, [1, 2.4], "#fff", 14, [0.6, 1]), 4);
  grain.repeat.set(3, 3);
  return [
    { geometry: merged(stalk), material: phys({ color: "#9cbf6a", roughness: 0.5, clearcoat: 0.2 }) },
    { geometry: merged(heads), material: phys({ color: "#2e5320", normalMap: grain, roughness: 0.85, sheen: 0.5, sheenColor: new THREE.Color("#6f8f5a") }) },
  ];
}

function buildPumpkin(): Part[] {
  const body = blob((d, u) => {
    const a = u * Math.PI * 2;
    const rib = 1 - 0.06 * Math.pow(Math.abs(Math.sin(a * 5)), 0.6) * Math.sin(Math.acos(Math.max(-1, Math.min(1, d.y))));
    const p = d.clone().multiplyScalar(rib);
    p.y *= 0.68;
    if (Math.abs(d.y) > 0.8) p.y -= Math.sign(d.y) * (Math.abs(d.y) - 0.8) * 0.9;
    return p;
  }, 96, 48);
  body.scale(0.15, 0.15, 0.15);
  const map = skin((g, w, h) => {
    g.fillStyle = "#d8661a";
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 10; k++) {
      const x = ((k + 0.5) / 10) * w;
      const gr = g.createLinearGradient(x - w / 20, 0, x + w / 20, 0);
      gr.addColorStop(0, "rgba(150,60,10,0.5)");
      gr.addColorStop(0.5, "rgba(250,150,60,0.35)");
      gr.addColorStop(1, "rgba(150,60,10,0.5)");
      g.fillStyle = gr;
      g.fillRect(x - w / 20, 0, w / 10, h);
    }
    mottle(g, w, h, 120, 40, "#f08a30", "#b85010", 0.25, 15);
  });
  const stem = lathe([[0.0001, 0], [0.018, 0], [0.014, 0.03], [0.012, 0.05], [0.0001, 0.052]], 12).applyMatrix4(mat4([0, 0.085, 0], [0, 0, 0.25]));
  return [
    { geometry: body, material: phys({ map, roughness: 0.5, clearcoat: 0.25 }) },
    { geometry: stem, material: phys({ color: "#6a6a3a", roughness: 0.85 }) },
  ];
}

// ------------------------------------------------------------------------------------------------ specs

const SPECS: Record<ProduceKind, Spec> = {
  apple: { scan: scanOf("food_apple_01"), size: 0.084, flesh: { across: "y", paint: FLESH.apple } },
  greenApple: { scan: scanOf("food_apple_01", undefined, "#b9e276"), size: 0.082, flesh: { across: "y", paint: FLESH.greenApple } },
  pear: { scan: scanOf("food_pears_asian_01", "food_pears_asian_01_b"), size: 0.105, flesh: { across: "x", paint: FLESH.pear } },
  banana: { scan: scanOf("bananas", "bananas_a"), size: 0.19 },
  bananas: { scan: scanOf("bananas", "bananas_bunch"), size: 0.22 },
  orange: { build: buildOrange, size: 0.08, flesh: { across: "y", paint: FLESH.orange } },
  lemon: { scan: scanOf("lemon"), size: 0.088, flesh: { across: "y", paint: FLESH.lemon } },
  lime: { scan: scanOf("food_lime_01"), size: 0.062, flesh: { across: "y", paint: FLESH.lime } },
  strawberry: { build: buildStrawberry, size: 0.044 },
  grapes: { build: () => buildGrapes("#2e1430", "#8f86a8", 0), size: 0.15, rest: [0, 0, Math.PI / 2] },
  greenGrapes: { build: () => buildGrapes("#9db948", "#dfe7c2", 0.35), size: 0.15, rest: [0, 0, Math.PI / 2] },
  watermelon: { build: buildWatermelon, size: 0.33, rest: [Math.PI / 2, 0, 0], flesh: { across: "y", paint: FLESH.watermelon } },
  pineapple: { build: buildPineapple, size: 0.32 },
  avocado: { scan: scanOf("food_avocado_01"), size: 0.11, flesh: { across: "x", paint: FLESH.avocado, core: [0, -0.18, 0], pit: true } },
  kiwi: { scan: scanOf("food_kiwi_01"), size: 0.075, flesh: { across: "y", paint: FLESH.kiwi } },
  pomegranate: { scan: scanOf("food_pomegranate_01"), size: 0.1, flesh: { across: "y", paint: FLESH.pomegranate } },
  tomato: { build: buildTomato, size: 0.072, flesh: { across: "y", paint: FLESH.tomato } },
  carrot: { build: buildCarrot, size: 0.2, rest: [0, 0, Math.PI / 2 - 0.05] },
  lettuce: { build: buildLettuce, size: 0.2 },
  onion: { scan: scanOf("yellow_onion"), size: 0.08, flesh: { across: "y", paint: FLESH.onion } },
  potato: { build: buildPotato, size: 0.088, flesh: { across: "z", paint: FLESH.potato } },
  sweetPotato: { scan: scanOf("sweet_potato"), size: 0.15, rest: [0, 0, Math.PI / 2], flesh: { across: "y", paint: FLESH.sweetPotato } },
  pepper: { build: () => buildPepper("#b3140e"), size: 0.09 },
  yellowPepper: { build: () => buildPepper("#e9ad0c"), size: 0.09 },
  greenPepper: { build: () => buildPepper("#2e6a1c"), size: 0.09 },
  cucumber: { build: buildCucumber, size: 0.21, rest: [0, 0, Math.PI / 2], flesh: { across: "y", paint: FLESH.cucumber } },
  broccoli: { build: buildBroccoli, size: 0.15 },
  pumpkin: { build: buildPumpkin, size: 0.3 },
};

/** Every kind there is. */
export const PRODUCE_KINDS = Object.keys(SPECS) as ProduceKind[];

// ------------------------------------------------------------------------------------------------ scans

const scans = new Map<string, Promise<THREE.Group>>();
function loadScan(src: string) {
  let p = scans.get(src);
  if (!p) {
    p = new GLTFLoader().loadAsync(kitMedia(src)).then((g) => g.scene);
    scans.set(src, p);
  }
  return p;
}

function scanParts(scene: THREE.Group, s: Scan): Part[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (!s.node || m.name === s.node || m.parent?.name === s.node)) meshes.push(m);
  });
  return meshes.map((m) => {
    let material = m.material as THREE.MeshStandardMaterial;
    if (s.tint && material.map) {
      material = material.clone();
      const img = material.map!.image as CanvasImageSource & { width: number; height: number };
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d")!;
      // The red skin's light and shade, lifted to a pale grey, then the new colour multiplied in.
      g.filter = "grayscale(1) brightness(2.6) contrast(0.75)";
      g.drawImage(img, 0, 0);
      g.filter = "none";
      g.globalCompositeOperation = "multiply";
      g.fillStyle = s.tint;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-over";
      const t = new THREE.CanvasTexture(c);
      t.flipY = material.map!.flipY;
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = material.map!.wrapS;
      t.wrapT = material.map!.wrapT;
      t.anisotropy = 8;
      material.map = t;
    }
    return { geometry: m.geometry.clone(), material };
  });
}

// ------------------------------------------------------------------------------------------------ pieces

/** A kind ready to draw: its parts in metres, resting, centred on x/z with its bottom at y 0. */
export type Piece = { parts: Part[]; size: THREE.Vector3 };

const pieces = new Map<string, Piece[]>();

/** The parts of a kind at its real size, fruit-upright (axis y), centred on its middle. */
function whole(kind: ProduceKind, scene: THREE.Group | null): Part[] {
  const spec = SPECS[kind];
  const raw = spec.scan && scene ? scanParts(scene, spec.scan) : spec.build ? spec.build() : [];
  const box = new THREE.Box3();
  for (const p of raw) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const k = spec.size / Math.max(size.x, size.y, size.z);
  const m = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  return raw.map((p) => ({ geometry: p.geometry.clone().applyMatrix4(m), material: p.material }));
}

/** Turns parts so they rest, and stands them on y 0, centred. */
function rest(parts: Part[], r: THREE.Euler | null): Piece {
  const m = r ? new THREE.Matrix4().makeRotationFromEuler(r) : new THREE.Matrix4();
  const out = parts.map((p) => ({ geometry: p.geometry.clone().applyMatrix4(m), material: p.material }));
  const box = new THREE.Box3();
  for (const p of out) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  const c = box.getCenter(new THREE.Vector3());
  for (const p of out) p.geometry.translate(-c.x, -box.min.y, -c.z);
  return { parts: out, size: box.getSize(new THREE.Vector3()) };
}

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
/** The turn that brings a cut's normal up. */
const faceUp = (n: THREE.Vector3) => new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(n, AXES.y));

/**
 * The pieces a kind draws as: one whole, one half lying flesh up, two halves, or a slice. Each a list of
 * parts; "halves" gives two pieces, placed side by side by the caller.
 */
export function piecesOf(kind: ProduceKind, cutAs: Cut | undefined, scene: THREE.Group | null): Piece[] {
  const key = `${kind}|${cutAs ?? ""}`;
  const known = pieces.get(key);
  if (known) return known;
  const spec = SPECS[kind];
  const parts = whole(kind, scene);
  // The fruit's own frame for its flesh: the whole's box, before any resting turn.
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const restTurn = spec.rest ? new THREE.Euler(...spec.rest) : null;
  let out: Piece[];
  if (!cutAs || !spec.flesh) out = [rest(parts, restTurn)];
  else {
    const f = spec.flesh;
    const core = new THREE.Vector3(...(f.core ?? [0, 0, 0])).multiply(half);
    const flesh = fleshMaterial(fleshPicture(kind, f.paint), half, core, f.axis ?? "y");
    // The plane goes through the core across the chosen axis; the watermelon's slice is a round of it, halved.
    const n = AXES[f.across].clone();
    const offset = n.dot(core);
    /** Cuts the whole by planes in turn, each time keeping `normal · p <= offset`. Each new face is outlined on the closed piece: skin and the faces cut before. */
    const carve = (planes: [THREE.Vector3, number][], pit: boolean) => {
      let skins = parts.map((p) => p.geometry);
      let faces: THREE.BufferGeometry[] = [];
      for (const [dir, off] of planes) {
        const closed = merged([skins[0], ...faces].map((g) => ({ g, m: new THREE.Matrix4() })));
        const face = knife(closed, dir, off).face;
        closed.dispose();
        skins = skins.map((g) => knife(g, dir, off).kept);
        faces = faces.map((g) => knife(g, dir, off).kept).concat([face]);
      }
      const res: Part[] = [];
      skins.forEach((g, i) => (g.attributes.position.count ? res.push({ geometry: g, material: parts[i].material }) : g.dispose()));
      for (const g of faces) if (g.attributes.position.count) res.push({ geometry: markFruit(g), material: flesh });
      if (pit) {
        const r = half.x * 0.62;
        res.push({ geometry: new THREE.SphereGeometry(r, 32, 24).translate(core.x, core.y, core.z), material: phys({ color: "#6b3e1f", roughness: 0.32, clearcoat: 0.6 }) });
      }
      return res;
    };
    const back = n.clone().negate();
    if (cutAs === "half") out = [rest(carve([[n, offset]], !!f.pit), faceUp(n))];
    else if (cutAs === "halves") out = [rest(carve([[n, offset]], !!f.pit), faceUp(n)), rest(carve([[back, -offset]], false), faceUp(back))];
    else {
      // A round between two planes; the watermelon's halved into a half-moon.
      const t = Math.max(half.x, half.y, half.z) * 2 * (kind === "watermelon" ? 0.12 : 0.14);
      const planes: [THREE.Vector3, number][] = [[n, offset + t / 2], [back, -(offset - t / 2)]];
      if (kind === "watermelon") planes.push([AXES.x.clone(), 0]);
      out = [rest(carve(planes, false), faceUp(n))];
    }
  }
  pieces.set(key, out);
  return out;
}

/** The scans the kinds need, loaded; `null` for the built kinds. */
function useScans(kinds: readonly ProduceKind[]) {
  const srcs = [...new Set(kinds.map((k) => SPECS[k].scan?.src).filter(Boolean) as string[])].sort();
  const loaded = useLoaded(`produce ${srcs.join(",")}`, () => Promise.all(srcs.map((s) => loadScan(s))));
  return useMemo(() => {
    if (!loaded) return null;
    const by = new Map(srcs.map((s, i) => [s, loaded[i]]));
    return (k: ProduceKind) => (SPECS[k].scan ? (by.get(SPECS[k].scan!.src) ?? null) : null);
  }, [loaded]);
}

// ------------------------------------------------------------------------------------------------ Produce

export type ProduceProps = Place & {
  kind: ProduceKind;
  /** Metres along its longest side (default: its real size). */
  size?: number;
  /** Cut: one half lying flesh up, both halves side by side, or a slice (a watermelon's is a half-moon). Fruit with flesh to show only. */
  cut?: Cut;
  /** Changes it a little: size, colour and how it lies. */
  seed?: number;
};

/** One fruit or vegetable, real size, resting on its position. */
export const Produce: React.FC<ProduceProps> = ({ kind, size, cut: cutAs, seed = 0, ...place }) => {
  const scanFor = useScans([kind]);
  const list = useMemo(() => (scanFor ? piecesOf(kind, cutAs, scanFor(kind)) : null), [scanFor, kind, cutAs]);
  if (!list) return null;
  const k = (size ? size / SPECS[kind].size : 1) * (1 + 0.08 * (rand(seed, 3) - 0.5));
  const spread = list.length > 1 ? list[0].size.x * 0.62 + 0.01 : 0;
  return (
    <group {...at(place)}>
      <group scale={k} rotation-y={seed ? rand(seed, 5) * Math.PI * 2 : 0}>
        {list.map((piece, i) => (
          <group key={i} position-x={list.length > 1 ? (i ? spread : -spread) : 0} rotation-y={i ? 0.5 : -0.2}>
            {piece.parts.map((p, j) => (
              <mesh key={j} geometry={p.geometry} material={p.material} castShadow receiveShadow />
            ))}
          </group>
        ))}
      </group>
    </group>
  );
};

// ------------------------------------------------------------------------------------------------ piles

/** Many pieces in one go: each part of each kind one instanced mesh. */
type Item = { kind: ProduceKind; m: THREE.Matrix4; tint?: number };

const Pile: React.FC<{ items: Item[]; cutAs?: Cut }> = ({ items, cutAs }) => {
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))], [items]);
  const scanFor = useScans(kinds);
  const meshes = useMemo(() => {
    if (!scanFor) return [];
    const out: THREE.InstancedMesh[] = [];
    for (const kind of kinds) {
      const mine = items.filter((i) => i.kind === kind);
      const piece = piecesOf(kind, cutAs, scanFor(kind))[0];
      for (const part of piece.parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, mine.length);
        const c = new THREE.Color();
        mine.forEach((it, i) => {
          inst.setMatrixAt(i, it.m);
          const t = it.tint ?? 0;
          inst.setColorAt(i, c.setRGB(1 + t * 0.12, 1 + t * 0.06, 1 - t * 0.05));
        });
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        out.push(inst);
      }
    }
    return out;
  }, [scanFor, items, kinds, cutAs]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
};

/** The size a kind rests at, before any scan is loaded: from its spec, for packing. */
function footprint(kind: ProduceKind): [number, number, number] {
  const s = SPECS[kind].size;
  const shape: Partial<Record<ProduceKind, [number, number, number]>> = {
    banana: [0.19, 0.04, 0.12], bananas: [0.22, 0.13, 0.18], grapes: [0.15, 0.08, 0.08], greenGrapes: [0.15, 0.08, 0.08],
    carrot: [0.2, 0.032, 0.032], cucumber: [0.21, 0.046, 0.05], watermelon: [0.25, 0.24, 0.33], pineapple: [0.13, 0.36, 0.13],
    avocado: [0.075, 0.11, 0.075], pear: [0.065, 0.105, 0.065], sweetPotato: [0.15, 0.06, 0.06], lettuce: [0.2, 0.14, 0.2],
    broccoli: [0.13, 0.15, 0.13], pumpkin: [0.3, 0.2, 0.3], strawberry: [0.034, 0.044, 0.034], lemon: [0.064, 0.088, 0.064], potato: [0.064, 0.054, 0.088],
  };
  return shape[kind] ?? [s, s * 0.92, s];
}

/** Packs a box (inner [w, h, d], floor at y 0) with a kind: rows and layers, a heap on top. */
function packed(kind: ProduceKind | readonly ProduceKind[], inner: [number, number, number], fill: number, seed: number, heap = true): Item[] {
  const kinds = (typeof kind === "string" ? [kind] : kind) as ProduceKind[];
  const out: Item[] = [];
  const [w, h, d] = inner;
  const [fx, fy, fz] = footprint(kinds[0]);
  // Long things lie along the box's length.
  const along = fx > fz * 1.6;
  const sx = along ? fx : Math.max(fx, fz);
  const sz = along ? fz : Math.max(fx, fz);
  const nx = Math.max(1, Math.floor(w / (sx * 0.98)));
  const nz = Math.max(1, Math.floor(d / (sz * 0.98)));
  const layers = Math.max(1, Math.round((h * fill) / (fy * 0.85)));
  for (let l = 0; l < layers; l++)
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const off = l % 2 ? 0.5 : 0;
        if (l % 2 && (i === nx - 1 || j === nz - 1) && nx > 1 && nz > 1) continue;
        const x = -w / 2 + ((i + 0.5 + off) / nx) * w + (rand(seed, l, i, j) - 0.5) * sx * 0.15;
        const z = -d / 2 + ((j + 0.5 + off) / nz) * d + (rand(seed, l, j, i) - 0.5) * sz * 0.15;
        const y = l * fy * 0.82;
        const k = kinds[Math.floor(rand(seed, i, j, l + 7) * kinds.length)];
        out.push(item(k, [x, y, z], seed + l * 97 + i * 13 + j, along));
      }
  if (heap) {
    const top = layers * fy * 0.82;
    const n = Math.max(1, Math.round((nx * nz) / 3));
    for (let i = 0; i < n; i++) {
      const a = rand(seed, i, 41) * Math.PI * 2;
      const r = Math.sqrt(rand(seed, i, 42)) * 0.3;
      const k = kinds[Math.floor(rand(seed, i, 43) * kinds.length)];
      out.push(item(k, [Math.cos(a) * r * w, top - fy * 0.35, Math.sin(a) * r * d], seed + 500 + i, along));
    }
  }
  return out;
}

function item(kind: ProduceKind, p: [number, number, number], seed: number, along = false): Item {
  const turnY = along ? (rand(seed, 1) - 0.5) * 0.25 : rand(seed, 1) * Math.PI * 2;
  const tilt = (rand(seed, 2) - 0.5) * 0.35;
  const s = 0.94 + 0.12 * rand(seed, 3);
  return { kind, m: mat4(p, [tilt, turnY, (rand(seed, 4) - 0.5) * 0.3], s), tint: rand(seed, 5) - 0.5 };
}

// ------------------------------------------------------------------------------------------------ sets

/** A scanned container (bowl, basket, crate): its own model, at its size, on its position. */
function useContainer(src: string) {
  const scene = useLoaded(`container ${src}`, () => loadScan(src));
  return useMemo(() => {
    if (!scene) return null;
    const m = scene.clone(true);
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    const box = new THREE.Box3().setFromObject(m);
    m.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    return { object: m, size: box.getSize(new THREE.Vector3()) };
  }, [scene]);
}

export type FruitBowlProps = Place & {
  /** What is in it (default: apples, oranges, a pear, a lemon, bananas and grapes). */
  fruit?: readonly ProduceKind[];
  /** A turned wooden bowl or a wicker basket. */
  bowl?: "wood" | "basket";
  seed?: number;
};

/** A bowl of fruit for a table: a ring of fruit inside, more heaped on top, bananas over the edge. */
export const FruitBowl: React.FC<FruitBowlProps> = ({ fruit = ["apple", "orange", "pear", "greenApple", "lemon", "orange", "apple", "lime"], bowl = "wood", seed = 1, ...place }) => {
  const c = useContainer(bowl === "wood" ? `${MEDIA}/wooden_bowl_01/wooden_bowl_01.gltf` : `${MEDIA}/wicker_basket_01/wicker_basket_01.gltf`);
  const items = useMemo(() => {
    const out: Item[] = [];
    const R = bowl === "wood" ? 0.155 : 0.17;
    const floor = bowl === "wood" ? 0.03 : 0.025;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const k = fruit[i % fruit.length];
      const a = (i / n) * Math.PI * 2 + rand(seed, i) * 0.3;
      const r = R * 0.55;
      out.push(item(k, [Math.cos(a) * r, floor + 0.01, Math.sin(a) * r * (bowl === "wood" ? 1 : 0.75)], seed * 31 + i));
    }
    for (let i = 0; i < 3; i++) {
      const k = fruit[(i + 3) % fruit.length];
      const a = (i / 3) * Math.PI * 2 + 0.5;
      out.push(item(k, [Math.cos(a) * 0.035, floor + 0.065, Math.sin(a) * 0.035], seed * 57 + i));
    }
    return out;
  }, [fruit.join(","), bowl, seed]);
  if (!c) return null;
  return (
    <group {...at(place)}>
      <primitive object={c.object} />
      <Pile items={items} />
      <Produce kind="bananas" position={[0.02, 0.07, -0.04]} turn={30} />
      <Produce kind="grapes" position={[-0.07, 0.05, 0.06]} turn={-40} />
    </group>
  );
};

/** Wood for the crates and the stall: Poly Haven's photographed maps (pale pine, weathered planks), metre UVs. */
function useWood(name: string, tint = "#ffffff", bright = 1) {
  const maps = useLoaded(`wood ${name}`, () =>
    Promise.all([loadTexture(`${MEDIA}/${name}/${name}_diff.jpg`, true), loadTexture(`${MEDIA}/${name}/${name}_nor.jpg`, false), loadTexture(`${MEDIA}/${name}/${name}_rough.jpg`, false)]),
  );
  const m = useMemo(() => {
    if (!maps) return null;
    const mat = new THREE.MeshStandardMaterial({ map: maps[0], normalMap: maps[1], roughnessMap: maps[2], color: tint });
    mat.color.multiplyScalar(bright);
    return mat;
  }, [maps, tint, bright]);
  useEffect(() => () => m?.dispose(), [m]);
  return m;
}

const Slat: React.FC<{ p: [number, number, number]; s: [number, number, number]; m: THREE.Material; tile?: number }> = ({ p, s, m, tile = 0.6 }) => {
  const g = useMemo(() => metreUV(new THREE.BoxGeometry(...s), tile), [s[0], s[1], s[2], tile]);
  useEffect(() => () => g.dispose(), [g]);
  return <mesh geometry={g} material={m} position={p} castShadow receiveShadow />;
};

export type MarketCrateProps = Place & {
  /** What fills it; several kinds mix. */
  kind: ProduceKind | readonly ProduceKind[];
  /** A slatted wooden crate (poplar) or a plastic one. */
  crate?: "wood" | "plastic";
  /** 0..1 how full. */
  fill?: number;
  seed?: number;
};

const CRATE: [number, number, number] = [0.5, 0.24, 0.4];

/** A market crate full of produce: slatted wood or ventilated plastic, 50 × 40 cm. */
export const MarketCrate: React.FC<MarketCrateProps> = ({ kind, crate = "wood", fill = 0.85, seed = 1, ...place }) => {
  const wood = useWood("kitchen_wood", "#fff4e2", 1.05);
  const plastic = useContainer(`${MEDIA}/plastic_crate_02/plastic_crate_02.gltf`);
  const [w, h, d] = crate === "plastic" && plastic ? [plastic.size.x, plastic.size.y, plastic.size.z] : CRATE;
  const items = useMemo(() => packed(kind, [w - 0.04, h - 0.02, d - 0.04], fill, seed), [typeof kind === "string" ? kind : kind.join(","), w, h, d, fill, seed]);
  if (crate === "wood" && !wood) return null;
  if (crate === "plastic" && !plastic) return null;
  const t = 0.012;
  return (
    <group {...at(place)}>
      {crate === "plastic" && plastic ? (
        <primitive object={plastic.object.clone(true)} />
      ) : wood ? (
        <group>
          {/* Corner posts, three slats a side, a slatted floor. */}
          {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Slat key={`${sx}${sz}`} p={[sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02)]} s={[0.035, h, 0.035]} m={wood} />))}
          {[0.03, 0.115, 0.2].flatMap((y) => [
            ...[-1, 1].map((sz) => <Slat key={`l${y}${sz}`} p={[0, y + 0.02, sz * (d / 2 - t / 2)]} s={[w, 0.06, t]} m={wood} />),
            ...[-1, 1].map((sx) => <Slat key={`s${y}${sx}`} p={[sx * (w / 2 - t / 2), y + 0.02, 0]} s={[t, 0.06, d - 2 * t]} m={wood} />),
          ])}
          {[-0.14, -0.047, 0.047, 0.14].map((z) => <Slat key={`f${z}`} p={[0, 0.006, z * (d / 0.4)]} s={[w - 0.02, t, 0.08]} m={wood} />)}
        </group>
      ) : null}
      <group position-y={crate === "plastic" ? 0.02 : 0.014}>
        <Pile items={items} />
      </group>
    </group>
  );
};

export type MarketStallProps = Place & {
  /** The crates on its sloped front, left to right, two rows (default: a mixed market). */
  crates?: readonly (ProduceKind | readonly ProduceKind[])[];
  /** The awning's stripes. */
  awning?: [string, string];
  /** Price cards under the crates, in the same order ("" for none). */
  prices?: readonly string[];
  seed?: number;
};

const STALL_CRATES: ProduceKind[] = ["tomato", "orange", "apple", "lemon", "greenPepper", "potato", "carrot", "pepper"];
const STALL_PRICES = ["2,49 €/kg", "1,79 €/kg", "1,99 €/kg", "2,20 €/kg", "2,90 €/kg", "0,99 €/kg", "1,29 €/kg", "3,10 €/kg"];

/** A market stall: a wooden stand with crates tilted to the street, a striped awning, chalk price cards, melons and pumpkins at its feet. 2.4 m wide; the street at +z. */
export const MarketStall: React.FC<MarketStallProps> = ({ crates = STALL_CRATES, awning = ["#b3262b", "#f1ece0"], prices = STALL_PRICES, seed = 1, ...place }) => {
  const planks = useWood("weathered_planks", "#e0d2bc", 1.05);
  const cloth = useWood("hessian_230", "#e8dcc4", 1.1);
  const stripes = useMemo(() => {
    const t = canvasTexture(512, 64, (g, w, h) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? awning[1] : awning[0];
        g.fillRect((i / 8) * w, 0, w / 8, h);
      }
    });
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide });
  }, [awning[0], awning[1]]);
  useEffect(() => () => {
    stripes.map?.dispose();
    stripes.dispose();
  }, [stripes]);
  const cards = useMemo(
    () =>
      prices.map((p) =>
        p
          ? new THREE.MeshStandardMaterial({
              roughness: 0.9,
              map: canvasTexture(256, 128, (g, w, h) => {
                g.fillStyle = "#1e2422";
                g.fillRect(0, 0, w, h);
                g.strokeStyle = "#8a6a3a";
                g.lineWidth = 10;
                g.strokeRect(0, 0, w, h);
                g.fillStyle = "#f4f1e6";
                g.textAlign = "center";
                g.textBaseline = "middle";
                g.font = "600 44px 'Segoe Print', 'Comic Sans MS', cursive";
                g.fillText(p, w / 2, h / 2 + 2, w - 24);
              }, true, false),
            })
          : null,
      ),
    [prices.join("|")],
  );
  useEffect(() => () => cards.forEach((c) => c?.dispose()), [cards]);
  if (!planks || !cloth) return null;
  const W = 2.4;
  const D = 1.0;
  const top = 0.82;
  const slope = 0.32;
  const perRow = Math.ceil(crates.length / 2);
  const cw = W / perRow;
  return (
    <group {...at(place)}>
      {/* Legs, the table and its hessian skirt. */}
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Slat key={`leg${sx}${sz}`} p={[sx * (W / 2 - 0.05), top / 2, sz * (D / 2 - 0.05)]} s={[0.07, top, 0.07]} m={planks} tile={1.2} />))}
      <Slat p={[0, top, 0]} s={[W, 0.04, D]} m={planks} tile={1.2} />
      <mesh position={[0, top / 2, D / 2 + 0.005]} material={cloth} receiveShadow>
        <planeGeometry args={[W, top]} />
      </mesh>
      {/* Two tilted rows of crates on risers. */}
      {crates.map((k, i) => {
        const row = i < perRow ? 0 : 1;
        const col = row ? i - perRow : i;
        const x = -W / 2 + cw * (col + 0.5);
        const z = row ? -0.22 : 0.24;
        const y = top + 0.02 + (row ? 0.2 : 0.02);
        return (
          <group key={i} position={[x, y, z]} rotation-x={slope}>
            <MarketCrate kind={k} crate="wood" seed={seed * 11 + i} scale={Math.min(1, (cw - 0.04) / 0.5)} />
            {cards[i] ? (
              <mesh position={[0, 0.05, 0.215]} material={cards[i]!} rotation-x={-0.1}>
                <planeGeometry args={[0.18, 0.09]} />
              </mesh>
            ) : null}
          </group>
        );
      })}
      <Slat p={[0, top + 0.1, -0.22]} s={[W, 0.18, 0.38]} m={planks} tile={1.2} />
      {/* Posts and the awning. */}
      {[-1, 1].map((sx) => <Slat key={`p${sx}`} p={[sx * (W / 2 - 0.04), 1.1, -D / 2 + 0.04]} s={[0.06, 2.2, 0.06]} m={planks} tile={1.2} />)}
      {[-1, 1].map((sx) => <Slat key={`q${sx}`} p={[sx * (W / 2 - 0.04), 1.0, D / 2 - 0.04]} s={[0.06, 2.0, 0.06]} m={planks} tile={1.2} />)}
      <mesh position={[0, 2.12, 0.05]} rotation-x={-Math.PI / 2 + 0.2} material={stripes} castShadow receiveShadow>
        <planeGeometry args={[W + 0.3, D + 0.5, 1, 1]} />
      </mesh>
      <mesh position={[0, 1.9, D / 2 + 0.29]} material={stripes} castShadow>
        <planeGeometry args={[W + 0.3, 0.22]} />
      </mesh>
      {/* At its feet. */}
      <Produce kind="watermelon" position={[-W / 2 - 0.3, 0, 0.3]} turn={20} seed={seed + 1} />
      <Produce kind="watermelon" position={[-W / 2 - 0.25, 0, -0.1]} turn={70} seed={seed + 2} />
      <Produce kind="pumpkin" position={[W / 2 + 0.3, 0, 0.25]} seed={seed + 3} />
      <MarketCrate kind="lettuce" crate="plastic" position={[W / 2 + 0.35, 0, -0.35]} turn={-10} seed={seed + 4} />
    </group>
  );
};
