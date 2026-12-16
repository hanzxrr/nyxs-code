import { useEffect, useRef, type CSSProperties, type ElementType } from "react";
import { useReducedMotion } from "@/lib/appearance";
import { onFrame } from "@/lib/frameClock";
import { cn } from "@/lib/utils";

/** Text with a light going over it. The light moves with the frame clock and not with a CSS animation: a
 *  background's place isn't something the compositor can move alone, so the page redid it at every refresh. */
export function TextShimmer({
  children,
  as: Tag = "span",
  className,
  duration = 2,
  spread = 2,
}: {
  children: string;
  as?: ElementType;
  className?: string;
  duration?: number;
  spread?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    return onFrame(30, (now) => {
      const el = ref.current;
      if (el) el.style.backgroundPosition = `${(100 - ((now / (duration * 1000)) % 1) * 100).toFixed(1)}% center`;
    });
  }, [duration, still]);
  return (
    <Tag ref={ref} data-webview-inert className={cn("text-shimmer", className)} style={{ "--shimmer-spread": `${children.length * spread}px` } as CSSProperties}>
      {children}
    </Tag>
  );
}
