import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { invoke } from "@/lib/ipc";
import type { ShaderProgram } from "@/lib/mods/shader/compile";
import type { ShaderPlayer } from "@/lib/mods/shader/player";
import { shaderPath } from "@/lib/mods/shader/path";

/**
 * A theme's `Shader` played over its still Svg. The module file is read from the mod's folder and
 * compiled once per source; the canvas only shows once the GPU has compiled every pass, so the Svg
 * stays in view meanwhile. Nothing plays under Reduce Motion, and the player stops while the window
 * is hidden; any failure leaves the Svg alone (as Claude's apps do), with the reason in the console.
 */

/** Compiled programs by source text: switching sessions back to the same theme compiles nothing. */
const compiled = new Map<string, Promise<ShaderProgram>>();

async function programFor(source: string): Promise<ShaderProgram> {
  let p = compiled.get(source);
  if (!p) {
    p = import("@/lib/mods/shader/compile").then((m) => m.compileShader(source));
    compiled.set(source, p);
    p.catch(() => compiled.delete(source));
  }
  return p;
}

const reducedQuery = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const subscribeReduced = (cb: () => void) => {
  reducedQuery?.addEventListener("change", cb);
  return () => reducedQuery?.removeEventListener("change", cb);
};

export function ShaderLayer({ root, entry, module, values, still }: { root: string; entry?: string; module: string; values?: Record<string, number>; still: RefObject<HTMLImageElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  }, [values]);
  const [ready, setReady] = useState(false);
  const reduced = useSyncExternalStore(subscribeReduced, () => reducedQuery?.matches ?? false);

  useEffect(() => {
    if (reduced || !canvas.current) return;
    const path = shaderPath(root, entry, module);
    if (!path) {
      console.warn(`[theme shader] ${module} is outside the mod's folder`);
      return;
    }
    let player: ShaderPlayer | null = null;
    let dead = false;
    let feedDispose: (() => void) | null = null;
    const el = canvas.current;
    const onVisibility = () => {
      if (!player) return;
      if (document.hidden) player.stop();
      else player.start();
    };
    void (async () => {
      try {
        const source = await invoke<string>("nyxs_read_text", { path });
        if (!source.trim()) throw new Error(`${module} is empty or missing`);
        const program = await programFor(source);
        const [{ ShaderPlayer }, feedMod] = await Promise.all([import("@/lib/mods/shader/player"), import("@/lib/mods/shader/feed")]);
        if (dead) return;
        const feed = feedMod.createPointerFeed(feedMod.overApp);
        feedDispose = feed.dispose;
        player = new ShaderPlayer(el, program, () => ({ pointers: feed.read(), composer: feedMod.composerRect(), values: valuesRef.current ?? {} }), (reason) => {
          console.warn(`[theme shader] ${module} stopped: ${reason}`);
          if (!dead) setReady(false);
        });
        await player.prepare();
        if (dead) return;
        // The still is taken once it has loaded (the player waits for it).
        if (still.current) player.setScene(still.current);
        document.addEventListener("visibilitychange", onVisibility);
        if (!document.hidden) player.start();
        setReady(true);
      } catch (e) {
        console.warn(`[theme shader] ${module} isn't played: ${e instanceof Error ? e.message : String(e)}`);
        if (!dead) setReady(false);
      }
    })();
    return () => {
      dead = true;
      document.removeEventListener("visibilitychange", onVisibility);
      player?.dispose();
      feedDispose?.();
    };
  }, [root, entry, module, reduced, still]);

  if (reduced) return null;
  return <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" style={{ opacity: ready ? 1 : 0, transition: "opacity 400ms ease" }} />;
}
