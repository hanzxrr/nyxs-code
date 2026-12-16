import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

// An exported artboard shows its page's background as the browser paints it: over the whole page,
// also where the content doesn't reach. The editor's own exports run on a page with its engine;
// what they make is compared, pixel by pixel, with a screenshot of the same page opened alone.

const ENGINE = readFileSync("src-tauri/src/agent/artifact_editor.js", "utf8");
const W = 400;
const H = 300;

const pageOf = (css: string, body = "<h1>Short page</h1><p>Less tall than its artboard.</p>") =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px Arial}h1{margin:30px}p{margin:20px}${css}</style></head><body>${body}</body></html>`;

const picture = (w: number, h: number, inside: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${inside}</svg>`)}")`;
const DOT = picture(40, 40, "<rect width='20' height='40' fill='#0a7'/>");
const WIDE = picture(80, 20, "<rect width='80' height='20' fill='#1e40af'/><rect width='40' height='10' fill='#f59e0b'/>");

const PAGES: [string, string][] = [
  ["a color on the body", pageOf("body{background:#fffbe6}")],
  ["a gradient on the body", pageOf("body{background:linear-gradient(90deg,#1e40af,#f59e0b)}")],
  ["a gradient down the page, which repeats", pageOf("body{background:linear-gradient(#1e40af,#f59e0b)}")],
  ["a picture on the body, over a color", pageOf(`body{background:#fde ${DOT} 10px 6px}`)],
  ["a color on the html, and the body's own on its box", pageOf("html{background:#123}body{background:#fffbe6}")],
  ["a gradient on the html, with a margin and a border", pageOf("html{margin:12px;border:4px solid #c00;background:linear-gradient(90deg,#0a7,#fff)}body{margin:0}")],
  ["a background fixed to the window", pageOf("body{background:linear-gradient(#1e40af,#f59e0b) fixed}")],
  ["no background", pageOf("")],
  ["something behind the content", pageOf("body{background:#fffbe6}i{position:absolute;z-index:-1;left:20px;top:200px;width:120px;height:60px;background:#0a7}", "<h1>Short page</h1><i></i>")],
  ["a body that fills the page", pageOf("body{background:#fffbe6;min-height:300px;box-sizing:border-box;padding:1px}")],
];

// What only "Copy as SVG" has to work out for itself: the pictures are drawn by the browser.
const tall = (css: string) => pageOf(`body{height:200px;${css}}`, "");
const SVG_PAGES: [string, string][] = [
  ...PAGES.slice(0, 5),
  ...PAGES.slice(6, 8),
  ["to a side", tall("background:linear-gradient(to right,#1e40af,#f59e0b)")],
  ["to a corner", tall("background:linear-gradient(to bottom right,#1e40af 20%,#fff,#f59e0b)")],
  ["at an angle, with places in px", tall("background:linear-gradient(35deg,#1e40af 40px,#f59e0b 160px)")],
  ["stripes", tall("background:repeating-linear-gradient(45deg,#1e40af 0 20px,#fff 20px 40px)")],
  ["a circle", tall("background:radial-gradient(circle,#fff 0%,#1e40af 100%)")],
  ["an ellipse off its middle", tall("background:radial-gradient(closest-side at 30% 60%,#f59e0b,#1e40af)")],
  ["a picture that covers", tall(`background:${WIDE} center / cover`)],
  ["a picture that fits, once, over a gradient", tall(`background:${WIDE} right 10px bottom 20px / contain no-repeat,linear-gradient(90deg,#fff,#0a7)`)],
  ["a small picture in a row", tall(`background:#eee ${WIDE} 0 30px / 50px repeat-x`)],
  [
    "boxes with their own",
    pageOf(
      "body{background:#fffbe6}div{position:absolute;width:150px;height:100px;box-sizing:border-box}",
      `<div style="left:20px;top:20px;background:radial-gradient(circle,#f59e0b,#1e40af)"></div><div style="left:200px;top:20px;border:6px solid #123;background:linear-gradient(to top left,#0a7,#fff) no-repeat"></div><div style="left:20px;top:150px;background:${DOT}"></div><div style="left:200px;top:150px;border-radius:30px;background:linear-gradient(90deg,#c00,#00c)"></div>`,
    ),
  ],
];

type Kind = "png1" | "png2" | "pdf" | "copyPng" | "copySvg";
type Picture = { w: number; h: number; rgba: number[] };

// One page with the editor's modules loaded, and one to see the artboards' pages alone, for every
// case: loading them is nearly all the time a case would take.
test.describe.configure({ mode: "default", timeout: 90_000 });

let editor: Page;
let alone: Page;
let board = "";

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  editor = await browser.newPage({ baseURL, bypassCSP: true });
  alone = await browser.newPage({ viewport: { width: W, height: H } });
  await editor.route(/nyxspreview/, (r) => r.fulfill({ contentType: "text/html", body: board.replace("</body>", () => `<script>${ENGINE}</script></body>`) }));
  await editor.route("**/export-ground.html", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }));
  await editor.goto("/export-ground.html");
  await editor.evaluate(
    async ({ W, H }) => {
      const made: Blob[] = [];
      type Item = { items: Record<string, Blob | Promise<Blob>> };
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          invoke: async (cmd: string, args: Uint8Array | { options?: { defaultPath: string }; data?: string }) => {
            if (args instanceof Uint8Array) {
              // The file's bytes as the raw body (saveFileBytes), the way exports save now.
              if (cmd === "nyxs_artifact_save_bytes") return void made.push(new Blob([new Uint8Array(args)]));
            } else {
              if (cmd === "plugin:dialog|save") return args.options?.defaultPath;
              if (cmd === "nyxs_artifact_save_bytes" && args.data) return void made.push(new Blob([Uint8Array.from(atob(args.data), (c) => c.charCodeAt(0))]));
            }
            throw new Error(`not here: ${cmd}`);
          },
        },
        ClipboardItem: class {
          static supports(): boolean {
            return true;
          }
          constructor(readonly items: Record<string, Blob | Promise<Blob>>) {}
        },
      });
      Object.defineProperty(navigator, "clipboard", { value: { write: async ([item]: Item[]) => void made.push(await (item.items["image/png"] ?? item.items["image/svg+xml"])) } });
      const at = (path: string) => import(/* @vite-ignore */ `${location.origin}/src/${path}`);
      const [{ exportBoards }, { onPageEvent }, { boardFrames }] = await Promise.all([at("components/artifacts/design/exportDesign.ts"), at("lib/artifacts/design/boardBridge.ts"), at("lib/artifacts/design/frames.ts")]);
      // The open editor is what hears the artboards answer.
      onPageEvent(() => {});
      const size = { w: W, h: H };
      Object.assign(window, {
        async exportGround(kind: string): Promise<Picture> {
          made.length = 0;
          // A copy as SVG is written by the artboard on the canvas.
          let frame: HTMLIFrameElement | undefined;
          if (kind === "copySvg") {
            frame = document.createElement("iframe");
            frame.setAttribute("sandbox", "allow-scripts");
            frame.style.cssText = `border:0;width:${W}px;height:${H}px`;
            frame.src = `http://nyxspreview.localhost/?r=${Math.random()}`;
            document.body.append(frame);
            await new Promise((r) => (frame!.onload = r));
            boardFrames.set("main", frame);
          }
          await exportBoards({ kind, boards: [{ kind: "artboard", id: "main", source: "main", title: "Board", x: 0, y: 0, ...size, print: "fixed" }], artifactId: "a-1", t: { savedName: "{name}" } });
          boardFrames.clear();
          frame?.remove();
          if (!made.length) throw new Error("nothing was exported");
          let blob = made[0];
          if (kind === "pdf") {
            // The page's picture: the JPEG inside.
            const all = new Uint8Array(await blob.arrayBuffer());
            blob = new Blob([all.subarray(all.findIndex((b, i) => b === 0xff && all[i + 1] === 0xd8 && all[i + 2] === 0xff))], { type: "image/jpeg" });
          }
          const pic = new Image();
          pic.src = URL.createObjectURL(blob);
          await pic.decode();
          const ctx = new OffscreenCanvas(W, H).getContext("2d")!;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, W, H);
          ctx.drawImage(pic, 0, 0, W, H);
          return { w: pic.naturalWidth, h: pic.naturalHeight, rgba: [...ctx.getImageData(0, 0, W, H).data] };
        },
        async pixelsOf(png: string): Promise<number[]> {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const ctx = new OffscreenCanvas(W, H).getContext("2d")!;
          ctx.drawImage(img, 0, 0);
          return [...ctx.getImageData(0, 0, W, H).data];
        },
      });
    },
    { W, H },
  );
});

test.afterAll(async () => {
  await editor?.close();
  await alone?.close();
});

type Tools = { exportGround: (kind: string) => Promise<Picture>; pixelsOf: (png: string) => Promise<number[]> };

/** The size of what the export made, and the share of its pixels clearly another color than the
 *  page's own (text edges aren't drawn alike in both). */
async function compare(html: string, kind: Kind): Promise<{ size: number[]; off: number }> {
  board = html;
  await alone.setContent(html);
  const png = (await alone.screenshot({ scale: "css" })).toString("base64");
  return editor.evaluate(
    async ({ kind, png }) => {
      const { exportGround, pixelsOf } = window as unknown as Tools;
      const want = await pixelsOf(png);
      const got = await exportGround(kind);
      let off = 0;
      for (let i = 0; i < want.length; i += 4) if ([0, 1, 2, 3].some((k) => Math.abs(got.rgba[i + k] - want[i + k]) > 24)) off++;
      return { size: [got.w, got.h], off: off / (want.length / 4) };
    },
    { kind, png },
  );
}

for (const [name, html] of PAGES)
  test(`a PNG has the page's background: ${name}`, async () => {
    const got = await compare(html, "png1");
    expect(got.size).toEqual([W, H]);
    expect(got.off).toBeLessThan(0.02);
  });

for (const [kind, scale] of [["png2", 2], ["pdf", 3], ["copyPng", 2]] as [Kind, number][])
  test(`so has ${kind}`, async () => {
    const got = await compare(PAGES[1][1], kind);
    expect(got.size).toEqual([W * scale, H * scale]);
    expect(got.off).toBeLessThan(0.02);
  });

for (const [name, html] of SVG_PAGES)
  test(`a copy as SVG has the backgrounds: ${name}`, async () => {
    const got = await compare(html, "copySvg");
    expect(got.size).toEqual([W, H]);
    expect(got.off).toBeLessThan(0.03);
  });
