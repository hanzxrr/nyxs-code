import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { reducedMotion, useAppearance } from "@/lib/appearance";
import type { MascotEyes, ThreadMascot } from "@/lib/projects/types";
import { EYES, EYE_LINE } from "./critterSpec";
import { useMascotImage } from "./mascotImages";

/** The two white eye pills, drawn with CSS from the same numbers as the 3D ones. `unit` is how
 *  many pixels one body unit takes; `lift` moves them up by that many units. */
export function MascotEyesArt({ eyes, unit, lift = 0, className }: { eyes: MascotEyes; unit: number; lift?: number; className?: string }) {
  const [r, l, tilt, gap] = EYES[eyes];
  const w = 2 * r * unit, h = (l + 2 * r) * unit;
  return (
    <span aria-hidden className={cn("pointer-events-none absolute inset-0", className)}>
      {[-1, 1].map((side) => (
        <span
          key={side}
          className="absolute rounded-full bg-white"
          style={{
            width: w,
            height: h,
            left: `calc(50% + ${side * gap * unit - w / 2}px)`,
            top: `calc(50% - ${lift * unit + h / 2}px)`,
            transform: tilt ? `rotate(${tilt}rad)` : undefined,
          }}
        />
      ))}
    </span>
  );
}

/** What shows while the mascot is drawn, or for good without WebGL: a disc of its colours with
 *  its eyes. */
function MascotFallback({ mascot, size }: { mascot: ThreadMascot; size: number }) {
  const [root, tip] = mascot.colors;
  return (
    <span className="absolute inset-[8%] rounded-full" style={{ background: `radial-gradient(circle at 50% 40%, ${tip}, ${root} 75%)` }}>
      <MascotEyesArt eyes={mascot.eyes} unit={size * 0.84} lift={EYE_LINE[mascot.shape]} />
    </span>
  );
}

/** A thread's mascot as a picture, `size` pixels square (the shared renderer draws it once). */
export function Mascot({ mascot, size, className }: { mascot: ThreadMascot; size: number; className?: string }) {
  const url = useMascotImage(mascot, size);
  return (
    <span aria-hidden className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" draggable={false} className="block h-full w-full select-none" /> : <MascotFallback mascot={mascot} size={size} />}
    </span>
  );
}

/** A number in [0, 1) from a string, to offset a mascot's breeze and blinks from its neighbours'. */
// Out of the component: the React Compiler can't compile a function with `import()` in it.
const loadCritter = () => import("./critter");

function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0) / 4294967296;
}

/** A thread's mascot alive: fur in a breeze, a blink every few seconds, a breath and eyes on the
 *  pointer, drawn by the one shared animator (no WebGL context of its own). The still picture
 *  shows until the first frame, with reduced motion, and without WebGL. */
export function AnimatedMascot({ mascot, size, id = "", className }: { mascot: ThreadMascot; size: number; id?: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  // From the appearance state, not only a call: the React Compiler would keep the first answer.
  const motionPref = useAppearance().reduceMotion;
  const still = motionPref === "system" ? reducedMotion() : motionPref === "on";
  const { shape, eyes } = mascot;
  const [root, tip] = mascot.colors;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || still) return;
    let alive = true;
    let detach: (() => void) | null = null;
    const spec: ThreadMascot = { shape, eyes, colors: [root, tip] };
    void loadCritter()
      .then((m) => {
        if (!alive) return;
        detach = m.animateMascot({ canvas, spec, size, seed: seedOf(`${id}|${shape}|${root}|${eyes}`), onReady: () => alive && setReady(true) });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      detach?.();
      setReady(false);
    };
  }, [shape, eyes, root, tip, size, id, still]);
  return (
    <span aria-hidden className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {!ready && <Mascot mascot={mascot} size={size} className="absolute inset-0" />}
      {!still && <canvas ref={canvasRef} className={cn("absolute inset-0 block", !ready && "opacity-0")} style={{ width: size, height: size }} />}
    </span>
  );
}

/** A thread's mascot, animated, with its status dot at the bottom right; the dot's border is
 *  the colour of what it sits on (`ring`, e.g. "border-bg-0"). */
export function ThreadAvatar({ mascot, size, dot, ring, dotSize = 10, id }: { mascot: ThreadMascot; size: number; dot: string; ring: string; dotSize?: number; id?: string }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <AnimatedMascot mascot={mascot} size={size} id={id} />
      <span className={cn("absolute rounded-full border-2", dot, ring)} style={{ width: dotSize, height: dotSize, right: -1, bottom: -1 }} />
    </span>
  );
}
