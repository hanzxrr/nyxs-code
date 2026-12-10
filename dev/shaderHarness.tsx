import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { compileShader, FULLSCREEN_VERT, type ShaderProgram } from "@/lib/mods/shader/compile";
import { ShaderPlayer } from "@/lib/mods/shader/player";
import { composerRect, createPointerFeed, overApp } from "@/lib/mods/shader/feed";

/**
 * A theme shader on its own (dev only: `npm run dev`, then /dev/shader.html?scene=koi-pond): the
 * scene's still Svg with the compiled shader playing over it and a stand-in prompt box. The scenes
 * are the compiler's test fixtures; their stills come from dev/.shader-stills/ when generated there.
 * `window.__shader.check()` compiles every pass of every scene in this WebGL2 and lists the errors.
 */

const SOURCES = import.meta.glob("/src/lib/mods/shader/__tests__/fixtures/*.scene.txt", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const STILLS = import.meta.glob("/dev/.shader-stills/*.svg", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;

const nameOf = (path: string) => path.split("/").pop()!.replace(/\.scene\.txt$|\.svg$/, "");
const SCENES = Object.keys(SOURCES).map(nameOf).sort();
const sourceOf = (scene: string) => SOURCES[Object.keys(SOURCES).find((p) => nameOf(p) === scene)!];

function checkProgram(p: ShaderProgram): string[] {
  const c = document.createElement("canvas");
  const gl = c.getContext("webgl2")!;
  gl.getExtension("EXT_color_buffer_float");
  const errors: string[] = [];
  p.passes.forEach((pass, i) => {
    const frag = pass.kind === "buffer" ? pass.frag : pass.frag;
    if (!frag) return;
    const vert = pass.kind === "shapes" ? pass.vert : FULLSCREEN_VERT;
    for (const [type, src, label] of [[gl.VERTEX_SHADER, vert, "vert"], [gl.FRAGMENT_SHADER, frag, "frag"]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s) ?? "";
        const line = Number(/0:(\d+)/.exec(log)?.[1] ?? 0);
        const near = line ? src.split("\n").slice(Math.max(0, line - 3), line + 1).join("\n") : "";
        errors.push(`pass ${i} (${pass.kind}) ${label}: ${log.slice(0, 300)}\n${near}`);
      }
    }
  });
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return errors;
}

export function Harness() {
  const params = new URLSearchParams(location.search);
  const scene = params.get("scene") ?? "koi-pond";
  const [still, setStill] = useState<string | null>(null);
  const [status, setStatus] = useState("compiling…");
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const playerRef = useRef<ShaderPlayer | null>(null);

  useEffect(() => {
    const path = Object.keys(STILLS).find((p) => nameOf(p) === scene);
    if (path) void STILLS[path]().then((svg) => setStill(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`));
  }, [scene]);

  useEffect(() => {
    if (!canvas.current) return;
    let player: ShaderPlayer | null = null;
    const feed = createPointerFeed(overApp);
    const w = window as unknown as { __shader: Record<string, unknown> };
    w.__shader = {
      status: "compiling",
      /** Pixel statistics after `n` frames and how much `m` more frames change them. */
      probe: (n = 30, m = 30) => {
        const p = playerRef.current;
        if (!p) return null;
        const a = p.renderFrames(n);
        const b = p.renderFrames(m);
        let sum = 0;
        let sq = 0;
        let opaque = 0;
        let diff = 0;
        const px = a.length / 4;
        for (let i = 0; i < a.length; i += 4) {
          const l = (a[i] + a[i + 1] + a[i + 2]) / 3;
          sum += l;
          sq += l * l;
          if (a[i + 3] > 8) opaque++;
          diff += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        }
        const mean = sum / px;
        return { mean: Math.round(mean), spread: Math.round(Math.sqrt(sq / px - mean * mean)), covered: Math.round((opaque / px) * 100), moved: Math.round((diff / (px * 3)) * 100) / 100 };
      },
      fps: async () => {
        const p = playerRef.current;
        if (!p) return 0;
        const a = p.frames;
        await new Promise((r) => setTimeout(r, 2000));
        return (p.frames - a) / 2;
      },
      check: () => {
        const out: Record<string, string[]> = {};
        for (const s of SCENES) {
          try {
            out[s] = checkProgram(compileShader(sourceOf(s)));
          } catch (e) {
            out[s] = [`compile: ${e instanceof Error ? e.message : String(e)}`];
          }
        }
        return out;
      },
    };
    const t0 = performance.now();
    try {
      const program = compileShader(sourceOf(scene));
      const compiledMs = Math.round(performance.now() - t0);
      player = new ShaderPlayer(canvas.current, program, () => ({ pointers: feed.read(), composer: composerRect(), values: {} }), (reason) => {
        setStatus(`failed: ${reason}`);
        w.__shader.status = `failed: ${reason}`;
      });
      const p = player;
      playerRef.current = p;
      void p
        .prepare()
        .then(() => {
          if (img.current) p.setScene(img.current);
          p.start();
          const msg = `playing (compiled in ${compiledMs} ms, GPU ready in ${Math.round(performance.now() - t0)} ms)`;
          setStatus(msg);
          w.__shader.status = msg;
        })
        .catch((e) => {
          setStatus(`failed: ${e instanceof Error ? e.message : e}`);
          w.__shader.status = `failed: ${e instanceof Error ? e.message : e}`;
        });
    } catch (e) {
      const msg = `compile failed: ${e instanceof Error ? e.message : e}`;
      w.__shader.status = msg;
      queueMicrotask(() => setStatus(msg));
    }
    return () => {
      player?.dispose();
      feed.dispose();
    };
  }, [scene]);

  return (
    <div style={{ position: "fixed", inset: 0 }}>
      {still && <img ref={img} src={still} alt="" onLoad={(e) => playerRef.current?.setScene(e.currentTarget)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}
      <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <div data-composer style={{ position: "absolute", left: "50%", bottom: 24, width: 640, height: 96, marginLeft: -320, borderRadius: 12, background: "rgba(255,255,255,0.85)", border: "1px solid #ccc" }} />
      <div style={{ position: "absolute", left: 8, top: 8, padding: "4px 8px", background: "rgba(0,0,0,0.6)", color: "#fff", borderRadius: 4 }}>
        {SCENES.map((s) => (
          <a key={s} href={`?scene=${s}`} style={{ color: s === scene ? "#ffd479" : "#fff", marginRight: 8 }}>
            {s}
          </a>
        ))}
        <div>{status}</div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
