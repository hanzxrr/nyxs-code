import { onFrame } from "@/lib/frameClock";
import { FULLSCREEN_VERT, type ShaderBuffer, type ShaderPass, type ShaderProgram } from "./compile";

/**
 * Plays a compiled theme shader (compile.ts) on a WebGL2 canvas over the theme's still Svg: its
 * buffers as pairs of textures written in turn, its passes in order each frame, the picture drawn
 * premultiplied onto the canvas. The time, the pointers, the prompt box's place and the mod's
 * `values` are fed in from outside. Anything wrong (no WebGL2, a shader that won't compile, a lost
 * context, frames far too slow) stops it and calls `onFail`: the Svg under it then shows alone.
 */

export interface PointerState {
  /** x, y and last frame's x, y, each 0 to 1, y up. */
  where: [number, number, number, number];
  /** age, down, over, gone. */
  info: [number, number, number, number];
}

export interface PlayerFeed {
  pointers: PointerState[];
  /** The prompt box: left, bottom, right, top, each 0 to 1, y up. */
  composer: [number, number, number, number];
  values: Record<string, number>;
}

interface Target {
  tex: [WebGLTexture, WebGLTexture];
  fbo: [WebGLFramebuffer, WebGLFramebuffer];
  /** Which of the two holds the last write. */
  front: 0 | 1;
  w: number;
  h: number;
}

interface Compiled {
  pass: ShaderPass;
  prog: WebGLProgram | null;
  uniforms: Map<string, WebGLUniformLocation>;
  /** The buffers it samples. */
  samples: number[];
  scene: boolean;
}

const COMMON = ["u_time", "u_dt", "u_frame", "u_first", "u_fresh", "u_turn", "u_still", "u_pcount", "u_px", "u_size", "u_res", "u_composer", "u_pw", "u_pi", "u_val", "u_scene"];

/** Frames longer than this, for this long, mean the scene is too heavy for this machine. */
const SLOW_FRAME_MS = 120;
const SLOW_FOR_MS = 3000;

export class ShaderPlayer {
  private gl: WebGL2RenderingContext;
  private compiled: Compiled[] = [];
  private targets = new Map<number, Target>();
  private sceneTex: WebGLTexture | null = null;
  private sceneSource: TexImageSource | null = null;
  private offClock: (() => void) | null = null;
  private running = false;
  private last = 0;
  private time = 0;
  private dt = 1 / 30;
  private frame = 0;
  private onceDone = false;
  private sizeKey = "";
  private fresh = true;
  private slowSince = 0;
  private values: number[];
  private targetValues: number[];
  private failed = false;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly canvas: HTMLCanvasElement;
  private readonly program: ShaderProgram;
  private readonly feed: () => PlayerFeed;
  private readonly onFail: (reason: string) => void;

  constructor(canvas: HTMLCanvasElement, program: ShaderProgram, feed: () => PlayerFeed, onFail: (reason: string) => void) {
    this.canvas = canvas;
    this.program = program;
    this.feed = feed;
    this.onFail = onFail;
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 isn't available");
    this.gl = gl;
    if (program.buffers.some((b) => b.float) && !gl.getExtension("EXT_color_buffer_float")) throw new Error("float render targets aren't available");
    gl.getExtension("OES_texture_float_linear");
    this.vao = gl.createVertexArray();
    this.values = program.values.map((v) => v.low);
    this.targetValues = [...this.values];
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.fail("the GPU context was lost");
  };

  private fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    this.stop();
    this.onFail(reason);
  }

  /**
   * Compiles every pass's shaders. With KHR_parallel_shader_compile the driver compiles them off
   * the main thread and this waits frame by frame, so a big scene doesn't freeze the window.
   */
  async prepare(): Promise<void> {
    const gl = this.gl;
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const pending: { c: Compiled; vs: WebGLShader; fs: WebGLShader }[] = [];
    for (const pass of this.program.passes) {
      const c: Compiled = { pass, prog: null, uniforms: new Map(), samples: [], scene: false };
      this.compiled.push(c);
      const frag = pass.kind === "buffer" ? pass.frag : pass.frag;
      if (!frag) continue;
      const vert = pass.kind === "shapes" ? pass.vert : FULLSCREEN_VERT;
      const text = vert + frag;
      c.samples = this.program.buffers.filter((b) => new RegExp(`\\bu_b${b.id}\\b`).test(text)).map((b) => b.id);
      c.scene = /\bu_scene\b/.test(text);
      const vs = this.shader(gl.VERTEX_SHADER, vert);
      const fs = this.shader(gl.FRAGMENT_SHADER, frag);
      const prog = gl.createProgram()!;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      c.prog = prog;
      pending.push({ c, vs, fs });
    }
    if (parallel) {
      const done = (p: WebGLProgram) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) as boolean;
      while (!pending.every((p) => done(p.c.prog!))) {
        if (this.failed) return;
        // A timer, not a frame: frames don't come while the window is hidden.
        await new Promise((r) => setTimeout(r, 16));
      }
    }
    for (const { c, vs, fs } of pending) {
      const prog = c.prog!;
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(prog) || "unknown error";
        throw new Error(`a pass didn't compile: ${log.slice(0, 600)}`);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      const names = [...COMMON, ...c.samples.flatMap((id) => [`u_b${id}`, `u_bsize${id}`])];
      for (const n of names) {
        const loc = gl.getUniformLocation(prog, n) ?? gl.getUniformLocation(prog, `${n}[0]`);
        if (loc) c.uniforms.set(n, loc);
      }
    }
  }

  private shader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  }

  /**
   * Draws `n` frames now, `step` seconds apart, and reads the canvas back: for checks while the
   * window can't show it (requestAnimationFrame doesn't run then). Dev tools only.
   */
  renderFrames(n: number, step = 1 / 30): Uint8Array {
    for (let i = 0; i < n; i++) {
      this.dt = step;
      this.time += step;
      this.render();
    }
    const gl = this.gl;
    const out = new Uint8Array(this.canvas.width * this.canvas.height * 4);
    gl.readPixels(0, 0, this.canvas.width, this.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }

  /** Frames drawn so far. */
  get frames(): number {
    return this.frame;
  }

  /** The still Svg, as drawn under the canvas, for `scene.sample`. */
  setScene(source: TexImageSource | null): void {
    this.sceneSource = source;
    if (this.sceneTex) {
      this.gl.deleteTexture(this.sceneTex);
      this.sceneTex = null;
    }
  }

  setValues(values: Record<string, number> | undefined): void {
    this.program.values.forEach((d, i) => {
      const v = values?.[d.name];
      this.targetValues[i] = typeof v === "number" && Number.isFinite(v) ? Math.min(d.high, Math.max(d.low, v)) : d.low;
    });
  }

  start(): void {
    if (this.running || this.failed) return;
    this.running = true;
    this.last = performance.now();
    this.slowSince = 0;
    const tick = (now: number) => {
      if (!this.running) return;
      const gap = now - this.last;
      this.last = now;
      // A frame far slower than asked, for seconds on end: the scene is too heavy here.
      if (gap > SLOW_FRAME_MS && this.frame > 10) {
        if (!this.slowSince) this.slowSince = now;
        else if (now - this.slowSince > SLOW_FOR_MS) return this.fail("frames too slow");
      } else this.slowSince = 0;
      const step = Math.min(gap / 1000, 0.1);
      this.dt += (step - this.dt) * 0.3;
      this.time += step;
      try {
        this.render();
      } catch (e) {
        this.fail(e instanceof Error ? e.message : String(e));
      }
    };
    this.offClock = onFrame(this.program.fps, tick);
  }

  stop(): void {
    this.running = false;
    this.offClock?.();
    this.offClock = null;
  }

  dispose(): void {
    this.stop();
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    const gl = this.gl;
    for (const t of this.targets.values()) {
      t.tex.forEach((x) => gl.deleteTexture(x));
      t.fbo.forEach((x) => gl.deleteFramebuffer(x));
    }
    for (const c of this.compiled) if (c.prog) gl.deleteProgram(c.prog);
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  // ---- Frame

  private sizes() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, this.canvas.clientWidth);
    const cssH = Math.max(1, this.canvas.clientHeight);
    return { cssW, cssH, w: Math.max(1, Math.round(cssW * dpr)), h: Math.max(1, Math.round(cssH * dpr)) };
  }

  private bufferSize(b: ShaderBuffer, cssW: number, cssH: number, w: number, h: number): [number, number] {
    if (b.size) return b.size;
    if (b.scale !== undefined) return [Math.max(1, Math.min(2048, Math.round(cssW * b.scale))), Math.max(1, Math.min(2048, Math.round(cssH * b.scale)))];
    return [Math.min(2048, w), Math.min(2048, h)];
  }

  private resize(): boolean {
    const { cssW, cssH, w, h } = this.sizes();
    const key = `${cssW}x${cssH}@${w}x${h}`;
    if (key === this.sizeKey) return false;
    this.sizeKey = key;
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.gl;
    for (const b of this.program.buffers) {
      const [bw, bh] = this.bufferSize(b, cssW, cssH, w, h);
      const old = this.targets.get(b.id);
      if (old && old.w === bw && old.h === bh) {
        this.clearTarget(old);
        continue;
      }
      if (old) {
        old.tex.forEach((x) => gl.deleteTexture(x));
        old.fbo.forEach((x) => gl.deleteFramebuffer(x));
      }
      this.targets.set(b.id, this.makeTarget(b, bw, bh));
    }
    if (this.sceneTex) {
      gl.deleteTexture(this.sceneTex);
      this.sceneTex = null;
    }
    this.onceDone = false;
    return true;
  }

  private makeTarget(b: ShaderBuffer, w: number, h: number): Target {
    const gl = this.gl;
    const [internal, type] = b.float === 32 ? [gl.RGBA32F, gl.FLOAT] : b.float === 16 ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
    const linearOk = b.float !== 32 || !!gl.getExtension("OES_texture_float_linear");
    const mag = b.filter === "nearest" || !linearOk ? gl.NEAREST : gl.LINEAR;
    const min = b.filter === "mipmap" && linearOk ? gl.LINEAR_MIPMAP_LINEAR : mag;
    const wrap = b.wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const make = (): [WebGLTexture, WebGLFramebuffer] => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      if (b.filter === "mipmap") gl.generateMipmap(gl.TEXTURE_2D);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`a buffer of ${w}x${h} can't be drawn into`);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return [tex, fbo];
    };
    const a = make();
    const c = make();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: [a[0], c[0]], fbo: [a[1], c[1]], front: 0, w, h };
  }

  private clearTarget(t: Target): void {
    const gl = this.gl;
    for (const fbo of t.fbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private uploadScene(w: number, h: number): void {
    if (this.sceneTex || !this.sceneSource) return;
    // An image still loading would be drawn empty and kept so: it's taken once it has loaded.
    if (this.sceneSource instanceof HTMLImageElement && (!this.sceneSource.complete || !this.sceneSource.naturalWidth)) return;
    const gl = this.gl;
    // The Svg drawn at the canvas's size, as the page shows it (object-fit: cover).
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const src = this.sceneSource as CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
    const iw = src.naturalWidth || (src.width as number) || w;
    const ih = src.naturalHeight || (src.height as number) || h;
    const s = Math.max(w / iw, h / ih);
    ctx.drawImage(src, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.sceneTex = tex;
  }

  private render(): void {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error("the GPU context was lost");
    if (this.resize()) this.fresh = true;
    const { cssW, cssH, w, h } = this.sizes();
    this.uploadScene(w, h);
    const feed = this.feed();
    this.setValues(feed.values);
    const ease = 1 - Math.exp(-this.dt * 6);
    this.values = this.values.map((v, i) => v + (this.targetValues[i] - v) * ease);
    const pw = new Float32Array(16);
    const pi = new Float32Array(16);
    feed.pointers.slice(0, 4).forEach((p, i) => {
      pw.set(p.where, i * 4);
      pi.set(p.info, i * 4);
    });
    const vals = new Float32Array(8);
    vals.set(this.values.slice(0, 8));
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    for (const c of this.compiled) {
      const pass = c.pass;
      if (!c.prog) continue;
      if (pass.kind === "buffer") {
        const buf = this.program.buffers[pass.buffer];
        if (buf.once && this.onceDone) continue;
        const t = this.targets.get(buf.id)!;
        for (let turn = 0; turn < buf.repeat; turn++) {
          const back = (1 - t.front) as 0 | 1;
          gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo[back]);
          gl.viewport(0, 0, t.w, t.h);
          gl.disable(gl.BLEND);
          this.use(c, t.w, t.h, cssW, cssH, turn, feed, pw, pi, vals);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          t.front = back;
          if (buf.filter === "mipmap") this.mipmap(t);
        }
      } else if (pass.kind === "picture") {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.disable(gl.BLEND);
        this.use(c, w, h, cssW, cssH, 0, feed, pw, pi, vals);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        const into = pass.into === null ? null : this.targets.get(pass.into)!;
        let tw = w;
        let th = h;
        // Drawing into a buffer it also reads: the draw goes to the other texture, a copy of the
        // last write first, while it samples the last write itself.
        const reads = !!into && c.samples.includes(pass.into!);
        const back = into ? ((1 - into.front) as 0 | 1) : 0;
        if (into) {
          if (reads) {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, into.fbo[into.front]);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into.fbo[back]);
            gl.blitFramebuffer(0, 0, into.w, into.h, 0, 0, into.w, into.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
            gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo[back]);
          } else gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo[into.front]);
          tw = into.w;
          th = into.h;
        } else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, tw, th);
        if (pass.clear) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        gl.enable(gl.BLEND);
        if (pass.blend === "add") gl.blendFunc(gl.ONE, gl.ONE);
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.use(c, tw, th, cssW, cssH, 0, feed, pw, pi, vals);
        const mode = pass.draw === "points" ? gl.POINTS : pass.draw === "lines" ? gl.LINES : pass.draw === "strip" ? gl.TRIANGLE_STRIP : gl.TRIANGLES;
        gl.drawArraysInstanced(mode, 0, pass.count, pass.instances);
        gl.disable(gl.BLEND);
        if (into) {
          if (reads) into.front = back;
          if (this.program.buffers[pass.into!].filter === "mipmap") this.mipmap(into);
        }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.onceDone = true;
    this.fresh = false;
    this.frame++;
  }

  private mipmap(t: Target): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t.tex[t.front]);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private use(c: Compiled, tw: number, th: number, cssW: number, cssH: number, turn: number, feed: PlayerFeed, pw: Float32Array, pi: Float32Array, vals: Float32Array): void {
    const gl = this.gl;
    gl.useProgram(c.prog);
    const u = c.uniforms;
    const f = (n: string, v: number) => {
      const l = u.get(n);
      if (l) gl.uniform1f(l, v);
    };
    f("u_time", this.time);
    f("u_dt", this.dt);
    f("u_frame", this.frame);
    f("u_first", this.frame === 0 ? 1 : 0);
    f("u_fresh", this.fresh ? 1 : 0);
    f("u_turn", turn);
    f("u_still", 0);
    f("u_pcount", Math.min(4, feed.pointers.length));
    f("u_px", cssW / tw);
    const v2 = (n: string, x: number, y: number) => {
      const l = u.get(n);
      if (l) gl.uniform2f(l, x, y);
    };
    v2("u_size", cssW, cssH);
    v2("u_res", tw, th);
    const comp = u.get("u_composer");
    if (comp) gl.uniform4f(comp, ...feed.composer);
    const lw = u.get("u_pw");
    if (lw) gl.uniform4fv(lw, pw);
    const li = u.get("u_pi");
    if (li) gl.uniform4fv(li, pi);
    const lv = u.get("u_val");
    if (lv) gl.uniform1fv(lv, vals);
    let unit = 0;
    const bind = (loc: WebGLUniformLocation | undefined, tex: WebGLTexture | null) => {
      if (!loc) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
      unit++;
    };
    if (c.scene) bind(u.get("u_scene"), this.sceneTex);
    for (const id of c.samples) {
      const t = this.targets.get(id);
      if (!t) continue;
      bind(u.get(`u_b${id}`), t.tex[t.front]);
      v2(`u_bsize${id}`, t.w, t.h);
    }
  }
}
