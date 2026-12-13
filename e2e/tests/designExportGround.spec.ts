import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// An exported artboard shows its page's background as the browser paints it: over the whole page,
// also where the content doesn't reach. The editor's own exports run on a page with its engine;
// what they make is compared, pixel by pixel, with a screenshot of the same page opened alone.

const ENGINE = readFileSync("src-tauri/src/agent/artifact_editor.js", "utf8");
const W = 400;
const H = 300;

const pageOf = (css: string, body = "<h1>Short page</h1><p>Less tall than its artboard.</p>") =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px Arial}h1{margin:30px}p{margin:20px}${css}</style></head><body>${body}</body></html>`;

const DOT = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='20' height='40' fill='%230a7'/%3E%3C/svg%3E")`;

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

type Kind = "png1" | "png2" | "pdf" | "copyPng";

/** Runs the editor's export of an artboard with this page, and gives the pictures it made (a PDF's,
 *  taken out of it) as RGBA at 1×. */
async function exported(page: Page, html: string, kind: Kind): Promise<{ w: number; h: number; rgba: number[] }> {
  await page.route(/nyxspreview/, (r) => r.fulfill({ contentType: "text/html", body: html.replace("</body>", () => `<script>${ENGINE}</script></body>`) }));
  await page.route("**/export-ground.html", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }));
  await page.goto("/export-ground.html");
  return page.evaluate(
    async ({ kind, W, H }) => {
      const made: Blob[] = [];
      const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          invoke: async (cmd: string, args: { options?: { defaultPath: string }; data?: string }) => {
            if (cmd === "plugin:dialog|save") return args.options?.defaultPath;
            if (cmd === "nyxs_artifact_save_bytes" && args.data) return void made.push(new Blob([bytes(args.data)]));
            throw new Error(`not here: ${cmd}`);
          },
        },
        ClipboardItem: class {
          constructor(readonly items: Record<string, Promise<Blob>>) {}
        },
      });
      Object.defineProperty(navigator, "clipboard", {
        value: { write: async ([item]: { items: Record<string, Promise<Blob>> }[]) => void made.push(await item.items["image/png"]) },
      });
      // The open editor is what hears the artboards answer.
      const { onPageEvent } = await import(/* @vite-ignore */ `${location.origin}/src/lib/artifacts/design/boardBridge.ts`);
      onPageEvent(() => {});
      const { exportBoards } = await import(/* @vite-ignore */ `${location.origin}/src/components/artifacts/design/exportDesign.ts`);
      await exportBoards({ kind, boards: [{ kind: "artboard", id: "main", source: "main", title: "Board", x: 0, y: 0, w: W, h: H, print: "fixed" }], artifactId: "a-1", t: { savedName: "{name}" } });
      if (!made.length) throw new Error("nothing was exported");
      let blob = made[0];
      if (kind === "pdf") {
        // The page's picture: the JPEG inside.
        const all = new Uint8Array(await blob.arrayBuffer());
        const start = all.findIndex((b, i) => b === 0xff && all[i + 1] === 0xd8 && all[i + 2] === 0xff);
        blob = new Blob([all.subarray(start)], { type: "image/jpeg" });
      }
      const pic = await createImageBitmap(blob);
      const c = new OffscreenCanvas(W, H);
      const ctx = c.getContext("2d")!;
      ctx.drawImage(pic, 0, 0, W, H);
      return { w: pic.width, h: pic.height, rgba: [...ctx.getImageData(0, 0, W, H).data] };
    },
    { kind, W, H },
  );
}

/** The page opened alone, as RGBA. */
async function shown(page: Page, html: string): Promise<number[]> {
  await page.setViewportSize({ width: W, height: H });
  await page.setContent(html);
  const png = (await page.screenshot({ scale: "css" })).toString("base64");
  return page.evaluate(
    async ({ png, W, H }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const c = new OffscreenCanvas(W, H);
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(0, 0, W, H).data];
    },
    { png, W, H },
  );
}

/** The share of pixels clearly another color (text edges aren't drawn alike in both). */
function off(a: number[], b: number[]): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.max(...[0, 1, 2, 3].map((k) => Math.abs(a[i + k] - b[i + k]))) > 24) n++;
  return n / (a.length / 4);
}

for (const [name, html] of PAGES)
  test(`a PNG has the page's background: ${name}`, async ({ page, context }) => {
    const want = await shown(await context.newPage(), html);
    const got = await exported(page, html, "png1");
    expect([got.w, got.h]).toEqual([W, H]);
    expect(off(got.rgba, want)).toBeLessThan(0.02);
  });

for (const [kind, scale] of [["png2", 2], ["pdf", 3], ["copyPng", 2]] as [Kind, number][])
  test(`so has ${kind}`, async ({ page, context }) => {
    const html = PAGES[1][1];
    const want = await shown(await context.newPage(), html);
    const got = await exported(page, html, kind);
    expect([got.w, got.h]).toEqual([W * scale, H * scale]);
    expect(off(got.rgba, want)).toBeLessThan(0.02);
  });
