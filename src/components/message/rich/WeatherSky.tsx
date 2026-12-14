import { useEffect, useRef } from "react";
import { reducedMotion } from "@/lib/appearance";
import type { Condition } from "@/lib/rich/weather";

const W = 600;
const H = 260;
/** Falling drops and flakes rest after this long: the card may stay on screen for hours. */
const PLAY_MS = 20_000;
const FRAME_MS = 33;

interface Drop {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
}

const COUNT: Partial<Record<Condition, number>> = { rain: 70, storm: 110, snow: 60 };
const between = (a: number, b: number) => a + Math.random() * (b - a);

function drawStars(ctx: CanvasRenderingContext2D): void {
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.2 + ((i * 37) % 10) / 16})`;
    ctx.fillRect((i * 131) % W, (i * 47) % 130, 1.4, 1.4);
  }
}

/** Draws each drop or flake and moves it on. */
function fall(ctx: CanvasRenderingContext2D, drops: Drop[], snow: boolean): void {
  for (const d of drops) {
    if (snow) {
      ctx.fillStyle = `rgba(255,255,255,${d.alpha})`;
      ctx.beginPath();
      ctx.arc(d.x + Math.sin(d.y / 24) * 6, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(210,225,245,${d.alpha})`;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.size * 0.18, d.y + d.size);
      ctx.stroke();
      d.x -= d.speed * 0.18;
    }
    d.y += d.speed;
    if (d.y > H) {
      d.y = -d.size;
      d.x = between(0, W + 40);
    }
  }
}

/** What falls or drifts behind the weather card's numbers. It moves only while it is on screen,
 *  for a while, and stays still with reduced motion. */
export function WeatherSky({ condition, night }: { condition: Condition; night: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const falling = COUNT[condition] ?? 0;
  const snow = condition === "snow";
  const stars = night && (condition === "clear" || condition === "partly");
  const clouds = condition !== "clear" && condition !== "fog" && !stars;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || (!falling && !stars)) return;
    const drops = Array.from({ length: falling }, (): Drop => ({
      x: between(0, W),
      y: between(-20, H),
      size: snow ? between(1.2, 3) : between(8, 20),
      speed: snow ? between(0.5, 1.4) : between(7, 12),
      alpha: between(0.15, snow ? 0.8 : 0.4),
    }));
    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      if (stars) drawStars(ctx);
      fall(ctx, drops, snow);
    };
    draw();
    if (!falling || reducedMotion()) return;
    let frame = 0;
    let last = 0;
    let played = 0;
    const tick = (now: number) => {
      if (now - last >= FRAME_MS) {
        played += last ? Math.min(now - last, 100) : 0;
        last = now;
        draw();
      }
      if (played < PLAY_MS) frame = requestAnimationFrame(tick);
    };
    const watch = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (e.isIntersecting && played < PLAY_MS) frame = requestAnimationFrame(tick);
    });
    watch.observe(canvas);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [falling, snow, stars]);

  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden">
      {clouds && (
        <>
          <div className="absolute -right-10 -top-12 h-32 w-72 rounded-full bg-white/20 blur-2xl" />
          <div className="absolute -top-6 right-40 h-20 w-56 rounded-full bg-white/15 blur-2xl" />
        </>
      )}
      {condition === "clear" && !night && <div className="absolute -right-8 -top-16 h-44 w-44 rounded-full bg-white/25 blur-3xl" />}
      <canvas ref={ref} width={W} height={H} className="absolute inset-0 h-full w-full object-cover object-top" />
    </div>
  );
}
