import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { captionNeedsWords, captionWords, type CaptionToken } from "@/lib/video/captionLook";

const tokens: CaptionToken[] = [
  { text: "Esto", fromMs: 0, toMs: 400 },
  { text: " lo", fromMs: 400, toMs: 800 },
  { text: " cambia", fromMs: 800, toMs: 1200 },
];

describe("captionLook", () => {
  it("is the same file in the app and in the runtime", () => {
    expect(readFileSync("src/lib/video/captionLook.ts").equals(readFileSync("src-tauri/resources/video-template/nyxs/engine/captionLook.ts"))).toBe(true);
  });

  it("draws plain lines as one run of text, and per-word looks word by word", () => {
    expect(captionNeedsWords({ mode: "line" })).toBe(false);
    expect(captionNeedsWords({ mode: "line", gradient: "linear-gradient(red, blue)" })).toBe(true);
    expect(captionNeedsWords({ mode: "word-highlight" })).toBe(true);
  });

  it("gives the spoken word its colour, size and pill, and dims the rest", () => {
    const words = captionWords({ mode: "word-highlight", highlightColor: "#FFE600", active: { scale: 1.2, background: "#7C3AED" }, dim: 0.4 }, tokens, 500);
    expect(words.map((w) => w.text)).toEqual(["Esto", "lo", "cambia"]);
    expect(words.map((w) => w.space)).toEqual([false, true, true]);
    expect(words[1].css).toMatchObject({ color: "#FFE600", transform: "scale(1.2)", backgroundColor: "#7C3AED", WebkitTextStroke: "0" });
    expect(words[0].css.opacity).toBe(0.4);
    expect(words[2].css.opacity).toBe(0.4);
  });

  it("hides the words not said yet when they appear one by one", () => {
    const words = captionWords({ mode: "word-highlight", reveal: true }, tokens, 500);
    expect(words.map((w) => w.css.visibility)).toEqual([undefined, undefined, "hidden"]);
  });

  it("fills the karaoke word as it is said, and only dims the ones not sung", () => {
    const words = captionWords({ mode: "karaoke", highlightColor: "#FFE600", dim: 0.7 }, tokens, 600);
    expect(words.map((w) => w.fill)).toEqual([1, 0.5, 0]);
    expect(words.map((w) => w.css.opacity)).toEqual([undefined, undefined, 0.7]);
    expect(words[1].fillColor).toBe("#FFE600");
  });

  it("is the same for the same moment", () => {
    const look = { mode: "word-highlight" as const, active: { glow: "#22D3EE", skew: -6 } };
    expect(captionWords(look, tokens, 900)).toEqual(captionWords(look, tokens, 900));
  });
});
