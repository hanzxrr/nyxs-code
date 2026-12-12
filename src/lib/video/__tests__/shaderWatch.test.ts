import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchShaders } from "../../../../src-tauri/resources/video-template/nyxs/shaderWatch";
import { logSlowShaders, readVideoLog, slowShadersSince } from "@/lib/video/videoControl";

const calls: string[] = [];
function kind() {
  return class {
    linkProgram() { calls.push("link"); }
    useProgram() { calls.push("use"); }
    drawArrays(...args: number[]) { calls.push(`draw ${args.join(",")}`); }
    drawElements() { calls.push("elements"); }
  };
}

beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers({ now: 10_000 });
});
afterEach(() => vi.useRealTimers());

describe("the player's watch on shaders", () => {
  it("tells of a link and of a program's first draw, before they run", () => {
    const Kind = kind();
    watchShaders((at) => calls.push(`say ${at}`), [undefined, Kind as unknown as typeof WebGL2RenderingContext]);
    const gl = new Kind() as unknown as WebGL2RenderingContext;
    const program = {} as WebGLProgram;
    gl.linkProgram(program);
    vi.advanceTimersByTime(4_000);
    gl.useProgram(program);
    gl.drawArrays(4, 0, 3);
    vi.advanceTimersByTime(4_000);
    gl.drawArrays(4, 0, 3);
    expect(calls).toEqual(["say 10000", "link", "use", "say 14000", "draw 4,0,3", "draw 4,0,3"]);
  });

  it("tells of a burst once, and of a program linked again", () => {
    const Kind = kind();
    const say = vi.fn();
    watchShaders(say, [Kind as unknown as typeof WebGL2RenderingContext]);
    const gl = new Kind() as unknown as WebGL2RenderingContext;
    const program = {} as WebGLProgram;
    for (let i = 0; i < 9; i++) gl.linkProgram({} as WebGLProgram);
    expect(say).toHaveBeenCalledTimes(1);
    gl.useProgram(program);
    gl.drawArrays(4, 0, 3);
    vi.advanceTimersByTime(1_000);
    gl.linkProgram(program);
    vi.advanceTimersByTime(1_000);
    gl.drawArrays(4, 0, 3);
    expect(say).toHaveBeenCalledTimes(3);
  });
});

describe("the agent's warning", () => {
  it("is in the log, and given to the capture that waited for it", () => {
    logSlowShaders("E:/w", "gummy", 11_720);
    expect(readVideoLog("E:/w", "gummy")[0]).toMatchObject({ level: "error", source: "scene" });
    expect(slowShadersSince("E:/w", "gummy", 9_000)).toContain("11.7 s");
    expect(slowShadersSince("E:/w", "gummy", 10_001)).toBeNull();
    expect(slowShadersSince("E:/w", "other", 0)).toBeNull();
  });
});
