import { describe, expect, it } from "vitest";
import { pageAssets, pngFits, readingOrder } from "@/components/artifacts/design/exportDesign";
import { isVideo } from "@/lib/artifacts/design/assets";
import { defaultPaper, paperOf } from "@/lib/artifacts/design/pdf";
import type { ArtboardItem } from "@/lib/artifacts/design/model";

const board = (id: string, x: number, y: number, w = 390, h = 844): ArtboardItem => ({ kind: "artboard", id, x, y, w, h, source: "board", title: id });

describe("design exports", () => {
  it("reads artboards row by row, left to right, as Claude's", () => {
    const list = [board("c", 900, 40), board("a", 0, 0), board("d", 0, 1000), board("b", 450, 10)];
    expect(readingOrder(list).map((b) => b.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("picks the paper from the width, the shape, then the language", () => {
    expect(paperOf({ w: 816, h: 300 })).toBe("letter");
    expect(paperOf({ w: 794, h: 300 })).toBe("a4");
    expect(paperOf({ w: 408, h: 528 })).toBe("letter");
    expect(paperOf({ w: 500, h: 500, paper: "a4" })).toBe("a4");
    expect(defaultPaper("en")).toBe("letter");
    expect(defaultPaper("es-NI")).toBe("letter");
    expect(defaultPaper("es-DO")).toBe("a4");
    expect(defaultPaper("es-ES")).toBe("a4");
  });

  it("keeps PNGs within Claude's limits", () => {
    expect(pngFits(1440, 1024, 2)).toBe(true);
    expect(pngFits(7000, 800, 2)).toBe(false);
    expect(pngFits(11000, 11000, 1)).toBe(false);
  });
});

describe("pictures in an export", () => {
  it("gathers the pictures a page uses and points at them inside the zip", () => {
    const html = '<img src="http://nyxspreview.localhost/__nyxs/artifact/a-1/assets/img-x1.png"><img src="/__nyxs/artifact/a-1/assets/img-y2.jpg"><div style="background:url(assets/img-z3.webp)"></div>';
    const out = pageAssets(html);
    expect(out.names.sort()).toEqual(["img-x1.png", "img-y2.jpg", "img-z3.webp"]);
    expect(out.html).toContain('src="assets/img-x1.png"');
    expect(out.html).toContain('src="assets/img-y2.jpg"');
    expect(out.html).not.toContain("__nyxs");
  });

  it("takes videos along too, and knows a video file", () => {
    const out = pageAssets('<video data-dc-drop src="/__nyxs/artifact/a-1/assets/vid-k9.mp4" controls></video>');
    expect(out.names).toEqual(["vid-k9.mp4"]);
    expect(out.html).toContain('src="assets/vid-k9.mp4"');
    expect(isVideo(new File([], "a.mp4", { type: "video/mp4" }))).toBe(true);
    expect(isVideo(new File([], "a.png", { type: "image/png" }))).toBe(false);
  });
});
