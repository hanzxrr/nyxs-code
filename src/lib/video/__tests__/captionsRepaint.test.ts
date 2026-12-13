import path from "node:path";
import { build, type Rolldown } from "vite";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import * as React from "react";
import { beforeAll, describe, expect, it } from "vitest";

const file = path.resolve(__dirname, "../../../..", "src-tauri/resources/video-template/nyxs/engine/captions.tsx");

let js = "";
beforeAll(async () => {
  const built = (await build({
    configFile: false,
    logLevel: "silent",
    oxc: { jsx: { runtime: "classic" } },
    build: { write: false, minify: false, rolldownOptions: { input: file, external: (id) => id !== file, preserveEntrySignatures: "strict", output: { format: "cjs" } } },
  })) as Rolldown.RolldownOutput;
  js = built.output[0].code;
});

/** The engine's Remotion isn't installed here, so the file is run with stand-ins for what it imports. */
function load(rendering: boolean) {
  const modules: Record<string, unknown> = {
    react: { __esModule: true, default: React, ...React, useMemo: (f: () => unknown) => f() },
    remotion: { getRemotionEnvironment: () => ({ isRendering: rendering }), useVideoConfig: () => ({ width: 1080, height: 1920 }) },
    "@remotion/captions": { createTikTokStyleCaptions: () => ({ pages: [] }) },
    "./text": { textStyleCss: () => ({}) },
  };
  const module = { exports: {} as Record<string, (props: object) => ReactElement> };
  new Function("require", "module", "exports", js)((name: string) => modules[name], module, module.exports);
  return module.exports.CaptionsContent;
}

/** The box drawn besides the text, if any. */
function boxOf(rendering: boolean, frame: number, transitionIn?: object) {
  const clip = { captions: [], style: {}, mode: "line", transitionIn };
  const shown = load(rendering)({ clip, frame, fps: 30 });
  const [box] = ([] as ReactNode[]).concat((shown.props as { children: ReactNode[] }).children);
  if (!isValidElement(box)) return null;
  return (box.type as (p: object) => ReactElement<{ style: Record<string, unknown> }>)(box.props as object).props.style;
}

describe("repainting the captions", () => {
  it("covers the picture with a box too faint to see", () => {
    for (const frame of [0, 10, 250, 251, 99999]) {
      const style = boxOf(true, frame);
      expect(style).toMatchObject({ position: "absolute", left: -1080, right: -1080, top: -1920, bottom: -1920, pointerEvents: "none" });
      const [blue, alpha] = String(style?.background).match(/[\d.]+/g)!.slice(2).map(Number);
      expect(blue).toBeLessThanOrEqual(255);
      // It rounds to nothing, whatever it is drawn over.
      expect(alpha).toBeGreaterThan(0);
      expect(alpha * 255).toBeLessThan(0.5);
    }
  });

  it("is never the same in two frames running of a page, whatever the pages of the render", () => {
    const colour = Array.from({ length: 600 }, (_, f) => boxOf(true, f)?.background);
    for (let pages = 1; pages <= 16; pages++) {
      for (let f = 0; f + pages < colour.length; f++) if (colour[f] === colour[f + pages]) throw new Error(`${pages} pages: frames ${f} and ${f + pages} are alike`);
    }
    // 600 frames drawn: close to 5 s on a CI runner, so it gets its own limit.
  }, 30_000);

  it("stays out of the editor, and of clips that flip", () => {
    expect(boxOf(false, 10)).toBeNull();
    expect(boxOf(true, 10, { kind: "flip", durationInFrames: 12 })).toBeNull();
    expect(boxOf(true, 10, { kind: "slide", durationInFrames: 12 })).not.toBeNull();
  });
});

