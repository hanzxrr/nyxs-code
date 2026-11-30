import { useEffect, useRef, useState } from "react";
import type { ThreadMascot } from "@/lib/projects/types";
import { useReducedMotion } from "@/lib/appearance";
import type { LiveCritter } from "./critter";
import { Mascot } from "./Mascot";

// Out of the component: the React Compiler can't compile a function with `import()` in it.
const loadCritter = () => import("./critter");

/** The mascot alive on its own WebGL canvas (the thread settings panel's big one): fur in a
 *  breeze, blinking, eyes on the pointer; still with reduced motion. Its context is freed when it
 *  unmounts. The picture shows until it is ready, and stays when there is no WebGL. */
export function LiveMascot({ mascot, size }: { mascot: ThreadMascot; size: number }) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<LiveCritter | null>(null);
  const mascotRef = useRef(mascot);
  const [ready, setReady] = useState(false);
  const still = useReducedMotion();
  const { shape, eyes } = mascot;
  const [root, tip] = mascot.colors;

  useEffect(() => {
    mascotRef.current = { shape, eyes, colors: [root, tip] };
    liveRef.current?.set(mascotRef.current);
  }, [shape, eyes, root, tip]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let alive = true;
    // A canvas of its own each time: a canvas whose context was given back can't make another.
    const canvas = document.createElement("canvas");
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.className = "absolute inset-0 block";
    void loadCritter()
      .then((m) => {
        if (!alive) return;
        const live = m.liveCritter(canvas, size, still);
        if (!live) return;
        host.appendChild(canvas);
        live.set(mascotRef.current);
        liveRef.current = live;
        setReady(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      liveRef.current?.dispose();
      liveRef.current = null;
      canvas.remove();
      setReady(false);
    };
  }, [size, still]);

  return (
    <span ref={hostRef} aria-hidden className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {!ready && <Mascot mascot={mascot} size={size} />}
    </span>
  );
}
