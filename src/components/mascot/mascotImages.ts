import { useEffect, useSyncExternalStore } from "react";
import { mascotKey } from "@/lib/projects/threadMascot";
import type { ThreadMascot } from "@/lib/projects/types";

// The small avatars (list rows, cards, shape buttons) are pictures: one shared off-screen
// renderer draws each mascot once per size, at 2x, and every row shows that image. A row never
// gets a WebGL context of its own.

/** A data URL once drawn; null when it can't be (no WebGL), so the fallback stays. */
const images = new Map<string, string | null>();
const queue: { key: string; spec: ThreadMascot; px: number }[] = [];
const listeners = new Set<() => void>();
let running = false;

/** Fewer strands for the small sizes: at 2x a 34 px avatar looks the same with half of them. */
const strandsFor = (px: number) => (px <= 96 ? 5000 : 8000);

const keyOf = (spec: ThreadMascot, px: number) => `${mascotKey(spec)}@${px}`;

async function drain() {
  if (running) return;
  running = true;
  try {
    const mod = await import("./critter").catch(() => null);
    while (queue.length) {
      const job = queue.shift()!;
      if (images.has(job.key)) continue;
      let url: string | null = null;
      try {
        url = mod ? mod.renderMascot(job.spec, job.px, strandsFor(job.px)) : null;
      } catch (e) {
        console.warn("[mascot] couldn't draw a mascot:", e);
      }
      images.set(job.key, url);
      listeners.forEach((l) => l());
      // One mascot per frame: a long list fills in without holding the page.
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    }
  } finally {
    running = false;
  }
}

function request(spec: ThreadMascot, px: number) {
  const key = keyOf(spec, px);
  if (images.has(key) || queue.some((j) => j.key === key)) return;
  queue.push({ key, spec, px });
  void drain();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The mascot's picture at `size` CSS pixels (drawn at 2x), or null while it is drawn or when it
 *  can't be. */
export function useMascotImage(spec: ThreadMascot, size: number): string | null {
  const px = Math.round(size * 2);
  const { shape, eyes } = spec;
  const [root, tip] = spec.colors;
  const key = keyOf(spec, px);
  const url = useSyncExternalStore(subscribe, () => images.get(key) ?? null);
  useEffect(() => request({ shape, eyes, colors: [root, tip] }, px), [shape, eyes, root, tip, px]);
  return url;
}
