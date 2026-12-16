import { useEffect, useRef, useState } from "react";
import { useAppearance, useReducedMotion, type ServerFillChoice } from "@/lib/appearance";
import { onFrame } from "@/lib/frameClock";
import { fillColors, pickEffect, registerFill, startFill, startProgress, type FillColors, type FillRun } from "@/lib/serverFill";

/** The theme's colours for a fill, read when it starts (the theme can change between starts). */
function themeColors(): FillColors {
  const css = getComputedStyle(document.documentElement);
  return fillColors(css.getPropertyValue("--accent"), css.getPropertyValue("--bg-100"));
}

/** The canvas's context scaled to the screen, its size in CSS pixels, kept in step on resize. */
function sizedContext(canvas: HTMLCanvasElement): { c: CanvasRenderingContext2D | null; size: { w: number; h: number }; stop: () => void } {
  const size = { w: 0, h: 0 };
  const c = canvas.getContext("2d");
  const fit = () => {
    const dpr = window.devicePixelRatio || 1;
    size.w = canvas.clientWidth;
    size.h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(size.w * dpr));
    canvas.height = Math.max(1, Math.round(size.h * dpr));
    c?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
  ro?.observe(canvas);
  return { c, size, stop: () => ro?.disconnect() };
}

const COMPLETE_S = 0.5;
/** Full, before the page opens: the swarm's last dots and the sand's last grains land. */
const FULL_HOLD_S = 0.25;
const FADE_S = 0.45;
/** How long a finished start waits for the server to show as up before taking it as a failure. */
const UP_GRACE_S = 0.6;

/**
 * Particles that fill a launch.json server's row while it starts (Settings › Appearance › Server
 * start animation). The row fills toward 90% while it waits, fills up once the server answers
 * (useDevServers waits for that, through finishFill, before opening the page), and just fades
 * when the start fails. Drawn under the row's content. `name` is the server's launch.json name.
 */
export function ServerFill({ name, running, up }: { name: string; running: boolean; up: boolean }) {
  const { serverFill } = useAppearance();
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const upRef = useRef(up);
  const runningRef = useRef(running);
  // Read by the frame loop, which outlives the render that started it.
  useEffect(() => {
    upRef.current = up;
    runningRef.current = running;
  });
  // Each start gets a number: the fill restarts on a new start only, and the end of a start
  // (running back to false) lets the fill finish and fade instead of cutting it off.
  const [startId, setStartId] = useState(running ? 1 : 0);
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (running) setStartId(startId + 1);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const effect = reduced ? (serverFill === "off" ? null : "plain") : pickEffect(serverFill);
    if (!startId || !canvas || !effect) return;
    const { c, size, stop } = sizedContext(canvas);
    if (!c) return stop;
    const colors = themeColors();
    let fill: FillRun | null = null;
    const t0 = performance.now();
    let last = t0;
    let p = 0;
    // When the start ended, the fill it had then, and when it began to fill up (null: failed or waiting).
    let ended: { at: number; p: number; upAt: number | null } | null = null;
    // The server answered (finishFill): told once the row is full, so its page can open.
    let full: (() => void) | null = null;
    const unregister = registerFill(name, () => new Promise<void>((resolve) => {
      const s = (performance.now() - t0) / 1000;
      if (!ended) ended = { at: s, p, upAt: s };
      else if (ended.upAt === null) ended.upAt = s;
      full = resolve;
    }));
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = (now - t0) / 1000;
      if (!fill && size.w > 0) fill = startFill(effect, size.w, size.h);
      let alpha = 1;
      if (!ended && !runningRef.current) ended = { at: s, p, upAt: null };
      if (!ended) p = startProgress(s);
      else {
        if (ended.upAt === null && upRef.current && s - ended.at <= UP_GRACE_S) ended.upAt = s;
        if (ended.upAt !== null) {
          const k = Math.min(1, (s - ended.upAt) / COMPLETE_S);
          p = ended.p + (1 - ended.p) * (1 - (1 - k) * (1 - k));
          // Full: a moment for the last particles to land, then the page may open.
          if (full && s - ended.upAt >= COMPLETE_S + FULL_HOLD_S) {
            full();
            full = null;
          }
          if (k >= 1) alpha = Math.max(0, 1 - (s - ended.upAt - COMPLETE_S - FULL_HOLD_S) / FADE_S);
        } else if (s - ended.at > UP_GRACE_S) {
          alpha = Math.max(0, 1 - (s - ended.at - UP_GRACE_S) / FADE_S);
        }
      }
      c.clearRect(0, 0, size.w, size.h);
      if (fill) {
        c.globalAlpha = alpha;
        fill.draw(c, { w: size.w, h: size.h, p, dt, t: now / 1000, colors });
        c.globalAlpha = 1;
      }
      if (alpha > 0) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      unregister();
      (full as (() => void) | null)?.();
      stop();
      c.clearRect(0, 0, canvas.width, canvas.height);
    };
    // Only a new start begins a fill; the setting is read as it starts, and its end comes from
    // the refs so the fade can finish.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startId]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}

const DEMO_FILL_S = 3.2;
const DEMO_HOLD_S = 1.4;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** The chosen animation playing over and over in a sample row, beside its setting. "Random"
 *  shows a different one each time round. `onDone` says when a fill completes (the sample row
 *  turns to "running", as a real one does) and when the next one begins. */
export function ServerFillDemo({ choice, onDone }: { choice: ServerFillChoice; onDone: (done: boolean) => void }) {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || choice === "off") return;
    const { c, size, stop } = sizedContext(canvas);
    if (!c) return stop;
    const colors = themeColors();
    let fill: FillRun | null = null;
    let t0 = performance.now();
    let last = t0;
    let done = false;
    // It loops for as long as its setting is on screen: on the shared clock, not at the screen's
    // own pace (240 a second on some).
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let s = (now - t0) / 1000;
      if (s > DEMO_FILL_S + DEMO_HOLD_S) {
        t0 = now;
        s = 0;
        fill = null;
      }
      if (!fill && size.w > 0) fill = startFill(reduced ? "plain" : (pickEffect(choice) ?? "swarm"), size.w, size.h);
      const finished = s >= DEMO_FILL_S;
      if (finished !== done) {
        done = finished;
        onDoneRef.current(finished);
      }
      c.clearRect(0, 0, size.w, size.h);
      const alpha = finished ? Math.max(0, 1 - (s - DEMO_FILL_S) / FADE_S) : 1;
      if (fill && alpha > 0) {
        c.globalAlpha = alpha;
        fill.draw(c, { w: size.w, h: size.h, p: easeInOut(Math.min(1, s / DEMO_FILL_S)), dt, t: now / 1000, colors });
        c.globalAlpha = 1;
      }
    };
    const offClock = onFrame(60, frame);
    return () => {
      offClock();
      stop();
      onDoneRef.current(false);
    };
  }, [choice, reduced]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
