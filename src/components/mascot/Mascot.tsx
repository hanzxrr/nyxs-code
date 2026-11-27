import { cn } from "@/lib/utils";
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

/** A thread's mascot with its status dot at the bottom right; the dot's border is the colour
 *  of what it sits on (`ring`, e.g. "border-bg-0"). */
export function ThreadAvatar({ mascot, size, dot, ring, dotSize = 10 }: { mascot: ThreadMascot; size: number; dot: string; ring: string; dotSize?: number }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <Mascot mascot={mascot} size={size} />
      <span className={cn("absolute rounded-full border-2", dot, ring)} style={{ width: dotSize, height: dotSize, right: -1, bottom: -1 }} />
    </span>
  );
}
