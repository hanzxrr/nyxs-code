import type { ReactNode } from "react";
import { LazyMotion } from "motion/react";

const importFeatures = () => import("@/lib/motionFeatures").then((m) => m.default);
// Tried again once after a moment (a dev server restarting, a busy disk), as lazyRetry does:
// until it loads, an `m.*` keeps its `initial` look.
const loadFeatures = () => importFeatures().catch(() => new Promise((resolve) => setTimeout(resolve, 800)).then(importFeatures));

/**
 * Gives the app's `m.*` components Motion's engine (animations, exits and layout), which loads in
 * its own chunk as this mounts: about 85 KB of the start bundle before. Every `m.*` needs this
 * above it; a bare `m.*` shows its `initial` look and never animates. Use `m`, not `motion`:
 * `motion.*` brings the whole engine back into the start bundle (startupImports.test.ts).
 */
export function MotionFeatures({ children }: { children: ReactNode }) {
  return <LazyMotion features={loadFeatures}>{children}</LazyMotion>;
}
