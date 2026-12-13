// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { cutStretch, fileState, frameStep, isOpaque, layOut, nextStretch, readManifest, readShots, reuseStretches, writeManifest } from "../../../../src-tauri/resources/video-template/nyxs/lib/sceneStretches.mjs";
import { projectFile, withoutGetters } from "../../../../src-tauri/resources/video-template/nyxs/scenePreview.mjs";

type Stretch = { from: number; durationInFrames: number; file?: string };

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "nyxs-stretch-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const spans = (list: Stretch[]) => list.map((s) => [s.from, s.from + s.durationInFrames]);

describe("cutting a scene into stretches", () => {
  it("covers every frame once, at the shots when it has them", () => {
    expect(spans(cutStretch([0, 290], { shots: [0, 115, 171, 210, 290], fps: 30 }))).toEqual([[0, 115], [115, 171], [171, 210], [210, 290]]);
  });

  it("splits a long shot and lets a very short one join its neighbour", () => {
    expect(spans(cutStretch([0, 300], { fps: 30 }))).toEqual([[0, 100], [100, 200], [200, 300]]);
    expect(spans(cutStretch([0, 100], { shots: [60, 70, 95], fps: 30 }))).toEqual([[0, 60], [60, 100]]);
  });

  it("at more than 30 fps only starts on frames it keeps", () => {
    expect([24, 30, 50, 60, 120].map(frameStep)).toEqual([1, 1, 2, 2, 4]);
    const cuts = cutStretch([0, 601], { shots: [151, 333], fps: 60, step: 2 });
    expect(cuts.every((s: Stretch) => s.from % 2 === 0)).toBe(true);
    expect(cuts.at(-1).from + cuts.at(-1).durationInFrames).toBe(601);
  });

  it("fills the gaps between the stretches that stay", () => {
    const ready = [{ from: 50, durationInFrames: 40, file: "50-40.mp4" }, { from: 60, durationInFrames: 10, file: "overlaps.mp4" }, { from: 150, durationInFrames: 900, file: "too-long.mp4" }];
    const all = layOut(200, ready, { fps: 30, step: 1 });
    expect(spans(all)).toEqual([[0, 50], [50, 90], [90, 200]]);
    expect(all.filter((s: Stretch) => s.file).map((s: Stretch) => s.file)).toEqual(["50-40.mp4"]);
  });

  it("draws first what the user is about to watch, then on, then what was before", () => {
    let pending = [0, 100, 200, 300].map((from) => ({ from, durationInFrames: 100 }));
    const order = [];
    while (pending.length) {
      const s = nextStretch(pending, 150);
      order.push(s.from);
      pending = pending.filter((p) => p !== s);
    }
    expect(order).toEqual([100, 200, 300, 0]);
  });

  it("reads the shots from the clip's start", () => {
    const dir = temp();
    expect(readShots(dir, 0)).toEqual([]);
    writeFileSync(path.join(dir, "shots.json"), JSON.stringify({ shots: [{ from: 30, to: 60 }, { from: 60, to: 90 }, { from: "x" }] }));
    expect(readShots(dir, 30)).toEqual([0, 30]);
  });
});

describe("stretches of earlier versions", () => {
  const setup = () => {
    const root = temp();
    const media = temp();
    writeFileSync(path.join(media, "sky.png"), "sky");
    const old = path.join(root, "old");
    const dir = path.join(root, "new");
    mkdirSync(old);
    mkdirSync(dir);
    const segment = (from: number, idle: string[], code: string) => {
      const file = `${from}-30.mp4`;
      writeFileSync(path.join(old, file), `video ${from}`);
      return { from, durationInFrames: 30, file, idle, code, transparent: false, reads: [["media", "sky.png", fileState(path.join(media, "sky.png"))]] };
    };
    writeManifest(old, { context: "same", segments: [segment(0, ["B"], "code-B"), segment(30, ["A"], "code-A")] });
    const reuse = (codeOf: (idle: string[]) => string, context = "same") => reuseStretches({ root, dir, context, codeOf, rootOf: () => media }).map((s: Stretch) => s.from);
    return { old, dir, media, reuse };
  };

  it("stay only where the code they ran is the same", () => {
    const { dir, reuse } = setup();
    expect(reuse((idle) => (idle[0] === "A" ? "another" : `code-${idle[0]}`))).toEqual([0]);
    expect(readFileSync(path.join(dir, "0-30.mp4"), "utf8")).toBe("video 0");
    expect(existsSync(path.join(dir, "30-30.mp4"))).toBe(false);
  });

  it("go when a picture they read changed, or is gone", () => {
    const { media, reuse } = setup();
    const same = (idle: string[]) => `code-${idle[0]}`;
    expect(reuse(same, "another size")).toEqual([]);
    writeFileSync(path.join(media, "sky.png"), "a new sky");
    expect(reuse(same)).toEqual([]);
    rmSync(path.join(media, "sky.png"));
    expect(reuse(same)).toEqual([]);
  });

  it("outlive the version they were drawn for", () => {
    const { old, dir, reuse } = setup();
    expect(reuse((idle) => `code-${idle[0]}`)).toEqual([0, 30]);
    rmSync(old, { recursive: true });
    expect(readFileSync(path.join(dir, "30-30.mp4"), "utf8")).toBe("video 30");
  });

  it("a record counts only with its file there, inside its folder", () => {
    const { old } = setup();
    const m = readManifest(old);
    writeManifest(old, { ...m, segments: [...m.segments, { from: 60, file: "60-30.mp4" }, { from: 90, file: "../x.mp4" }] });
    expect(readManifest(old).segments).toHaveLength(2);
    expect(readManifest(path.join(old, "nowhere"))).toBeNull();
  });
});

describe("seeing through a frame", () => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  /** A PNG with the given alpha per pixel, each row written with another filter. */
  const png = (alpha: number[][], type = 6) => {
    const width = alpha[0].length;
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(alpha.length, 4);
    head.set([8, type, 0, 0, 0], 8);
    const at = (y: number, x: number) => (y < 0 || x < 0 ? 0 : alpha[y][x]);
    const rows = alpha.map((row, y) => {
      const filter = y % 5;
      const bytes = row.flatMap((a, x) => {
        const [l, u, c] = [at(y, x - 1), at(y - 1, x), at(y - 1, x - 1)];
        const p = l + u - c;
        const paeth = Math.abs(p - l) <= Math.abs(p - u) && Math.abs(p - l) <= Math.abs(p - c) ? l : Math.abs(p - u) <= Math.abs(p - c) ? u : c;
        const guess = [0, l, u, (l + u) >> 1, paeth][filter];
        return [0, 0, 0, (a - guess + 256) % 256];
      });
      return Buffer.from([filter, ...bytes]);
    });
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  };
  const solid = () => Array.from({ length: 10 }, () => [255, 255, 255, 255]);

  it("tells a solid picture from one with a single clear pixel, whatever the row's filter", () => {
    expect(isOpaque(png(solid()))).toBe(true);
    for (let y = 0; y < 10; y++) {
      const rows = solid();
      rows[y][2] = 254;
      expect(isOpaque(png(rows))).toBe(false);
    }
  });

  it("a picture without alpha is solid", () => {
    expect(isOpaque(png([[255]], 2))).toBe(true);
  });
});

describe("what ran, from Chrome's list", () => {
  it("leaves out the bundle's own functions that only hand an export over", () => {
    const dir = temp();
    const code = "d(e, { Seq2: () => (/* binding */ Seq2), Tint: () => (common_Tint) }); const Seq2 = () => draw(1); const Tint = () => ({ a: 1 });";
    writeFileSync(path.join(dir, "7.bundle.js"), code);
    const at = (functionName: string, text: string) => ({ functionName, ranges: [{ startOffset: code.indexOf(text), endOffset: code.indexOf(text) + text.length, count: 1 }] });
    const real = [at("Seq2", "() => draw(1)"), at("Tint", "() => ({ a: 1 })")];
    const functions = [at("Seq2", "() => (/* binding */ Seq2)"), at("Tint", "() => (common_Tint)"), ...real];
    expect(withoutGetters({ url: "http://localhost:3000/7.bundle.js", functions }, dir)).toEqual(real);
    // Without the script at hand nothing is left out: those functions count as run.
    expect(withoutGetters({ url: "http://localhost:3000/gone.js", functions }, dir)).toEqual(functions);
  });
});

describe("the files a scene asks for", () => {
  it("knows the project's and the library's, also behind a video frame's address", () => {
    expect(projectFile("http://localhost:3000/public/media/a%20b/logo.png?x=1")).toEqual(["media", "a b/logo.png"]);
    expect(projectFile("http://localhost:3000/public/library/site.sky/sky.hdr")).toEqual(["library", "site.sky/sky.hdr"]);
    expect(projectFile(`http://localhost:3001/proxy?src=${encodeURIComponent("http://localhost:3000/public/media/clip.mp4")}&time=1`)).toEqual(["media", "clip.mp4"]);
  });

  it("leaves out everything else", () => {
    for (const url of ["http://localhost:3000/bundle.js", "https://example.com/media/a.png", "data:image/png;base64,AA", "not a url", "http://localhost:3000/public/media/..%2f..%2fsecret"]) expect(projectFile(url)).toBeNull();
  });
});
