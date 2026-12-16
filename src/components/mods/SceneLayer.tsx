import { useEffect, useRef, useState } from "react";
import type { ScenePlayer } from "@/lib/mods/scene/player";
import { isWindowAwake, onWindowAwake, useSystemReducedMotion } from "@/lib/windowInFront";

const RESIZED_MS = 200;

/**
 * A theme's animated Svg played on canvases over its picture, which stays in view until they are
 * ready (`onPlaying`) and for good when only the browser can play it. It rests while another window
 * is in front or nobody uses Nyxs.
 */
export function SceneLayer({ source, onPlaying }: { source: string; onPlaying: (source: string | null) => void }) {
  const ground = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState<string | null>(null);
  const reduced = useSystemReducedMotion();

  useEffect(() => {
    const [back, front] = [ground.current, stage.current];
    if (reduced || !back || !front || !source.includes("@keyframes")) return;
    let player: ScenePlayer | null = null;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (on: boolean) => {
      setReady(on ? source : null);
      onPlaying(on ? source : null);
    };
    const giveUp = (e: unknown) => {
      player?.dispose();
      player = null;
      if (dead) return;
      console.info(`[theme scene] left to the browser: ${e instanceof Error ? e.message : String(e)}`);
      show(false);
    };
    const turn = () => (isWindowAwake() ? player?.start() : player?.stop());
    const offFront = onWindowAwake(turn);
    const resized = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void player?.prepare().catch(giveUp), RESIZED_MS);
    });
    void (async () => {
      try {
        const { ScenePlayer } = await import("@/lib/mods/scene/player");
        if (dead) return;
        player = new ScenePlayer(source, back, front);
        await player.prepare();
        if (dead) return;
        resized.observe(front);
        turn();
        show(true);
      } catch (e) {
        giveUp(e);
      }
    })();
    return () => {
      dead = true;
      clearTimeout(timer);
      resized.disconnect();
      offFront();
      player?.dispose();
      show(false);
    };
  }, [source, reduced, onPlaying]);

  const look = { visibility: ready === source ? "visible" : "hidden" } as const;
  return (
    <>
      <canvas ref={ground} aria-hidden className="absolute inset-0 h-full w-full" style={look} />
      <canvas ref={stage} aria-hidden className="absolute inset-0 h-full w-full" style={look} />
    </>
  );
}
