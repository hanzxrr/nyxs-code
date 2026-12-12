// Why the app stands still when a scene builds shaders, for the player to tell Nyxs.

type Context = WebGLRenderingContext | WebGL2RenderingContext;

/** Programs built in a burst are told once. */
const SAY_EVERY_MS = 250;
const DRAWS = ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"] as const;

/**
 * Calls `say` just before a scene has the graphics card build a program, or draw with one for the first
 * time: the driver may leave most of the work for that draw (a raymarched scene linked in 4 s and then
 * took 32 s to draw one pixel, 2026-12-12). The app and this page share one GPU process, so the whole
 * window waits meanwhile and neither page has a script to blame.
 */
export function watchShaders(
  say: (at: number) => void,
  kinds: ({ prototype: Context } | undefined)[] = [window.WebGLRenderingContext, window.WebGL2RenderingContext],
): void {
  let last = -Infinity;
  const tell = () => {
    const at = Date.now();
    if (at - last < SAY_EVERY_MS) return;
    last = at;
    say(at);
  };
  const using = new WeakMap<object, WebGLProgram | null>();
  const drawn = new WeakSet<WebGLProgram>();
  for (const kind of kinds) {
    if (!kind) continue;
    const proto = kind.prototype as WebGL2RenderingContext;
    const { linkProgram, useProgram } = proto;
    proto.linkProgram = function (program) {
      drawn.delete(program);
      tell();
      linkProgram.call(this, program);
    };
    proto.useProgram = function (program) {
      using.set(this, program);
      useProgram.call(this, program);
    };
    for (const name of DRAWS) {
      const draw = proto[name] as ((...args: unknown[]) => void) | undefined;
      if (!draw) continue;
      (proto as unknown as Record<string, unknown>)[name] = function (this: Context, ...args: unknown[]) {
        const program = using.get(this);
        if (program && !drawn.has(program)) {
          drawn.add(program);
          tell();
        }
        draw.apply(this, args);
      };
    }
  }
}
