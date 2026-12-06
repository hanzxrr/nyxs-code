import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@/lib/ipc";
import { PREVIEW_ORIGIN } from "@/lib/previewWebview";
import { ask, type Rect } from "@/lib/artifacts/design/boardBridge";
import { boardPage, boardSrc, designSnapshot } from "@/lib/artifacts/design/designStore";
import { componentNamed, expandInstances } from "@/lib/artifacts/design/components";
import { MAIN_BOARD_ID, type ArtboardItem, type DesignDoc } from "@/lib/artifacts/design/model";
import { buildPdf, flowSlices, PAPER, paperOf, type PdfLink, type PdfPage, type PdfText } from "@/lib/artifacts/design/pdf";
import { frameFor } from "@/lib/artifacts/design/frames";

export type ExportKind = "png1" | "png2" | "pdf" | "html" | "allPdf" | "allPng" | "selectedPdf" | "project" | "copyPng" | "copySvg" | "copyHtml" | "elementPng1" | "elementPng2" | "element";

const boardKey = (b: ArtboardItem) => (b.source === "main" ? MAIN_BOARD_ID : b.id);

/** A file name from a title, as Claude's: the title as written, without the characters a file
 *  name can't hold (/\\:*?"<>|% and control characters), up to 100 characters. */
const fileName = (s: string, fallback = "Artboard") =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[/\\:*?"<>|%\u0000-\u001f]/g, "").trim().slice(0, 100) || fallback;

/** `name.ext`, or `name (2).ext`… when the zip already has one by that name. */
function unique(name: string, ext: string, used: Set<string>): string {
  let out = `${name}.${ext}`;
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${name} (${n}).${ext}`;
  used.add(out.toLowerCase());
  return out;
}

/** Artboards in reading order, as Claude's: row by row from the top, left to right in a row. */
export function readingOrder(boards: ArtboardItem[]): ArtboardItem[] {
  const rows: ArtboardItem[][] = [];
  for (const b of [...boards].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const row = rows[rows.length - 1];
    // In the row when it starts above the middle of the row's first artboard.
    if (row && b.y < row[0].y + row[0].h / 2) row.push(b);
    else rows.push([b]);
  }
  return rows.flatMap((r) => r.sort((a, c) => a.x - c.x));
}

/** The largest PNG Claude makes: 12 000 px a side, 120 million pixels. */
export const pngFits = (w: number, h: number, scale: number) => w * scale <= 12000 && h * scale <= 12000 && w * h * scale * scale <= 120e6;

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const pngImage = (b64png: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `data:image/png;base64,${b64png}`;
  });

/**
 * A picture of an artboard (or a part of it) at `scale` pixels per CSS pixel, taken from the
 * screen as the thumbnails are (`preview_capture_png`, the only way into the sandboxed page): the
 * board is shown alone over the app, at the zoom that gives that scale, one window-sized tile at
 * a time, and the tiles are put together.
 */
export async function captureBoard(artifactId: string, board: ArtboardItem, scale: number, clip?: Rect): Promise<HTMLCanvasElement> {
  const area = clip ?? { x: 0, y: 0, w: board.w, h: board.h };
  const dpr = window.devicePixelRatio || 1;
  const zoom = scale / dpr;
  const outW = Math.max(1, Math.round(area.w * scale));
  const outH = Math.max(1, Math.round(area.h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const shade = document.createElement("div");
  shade.setAttribute("data-design-export", "");
  shade.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:#fff;overflow:hidden;pointer-events:none";
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts allow-forms");
  frame.style.cssText = `position:absolute;left:0;top:0;border:0;width:${board.w}px;height:${board.h}px;transform-origin:0 0;background:#fff`;
  frame.src = boardSrc(PREVIEW_ORIGIN, artifactId, boardKey(board), Date.now(), false);
  shade.appendChild(frame);
  document.body.appendChild(shade);
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      setTimeout(resolve, 4000);
    });
    // Fonts and pictures settle a moment after the page loads.
    await sleep(700);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cw = area.w * zoom;
    const ch = area.h * zoom;
    for (let ty = 0; ty < ch; ty += vh) {
      for (let tx = 0; tx < cw; tx += vw) {
        frame.style.transform = `translate(${-(area.x * zoom + tx)}px, ${-(area.y * zoom + ty)}px) scale(${zoom})`;
        await sleep(120);
        const w = Math.min(vw, cw - tx);
        const h = Math.min(vh, ch - ty);
        const png = await invoke<string>("preview_capture_png", { x: 0, y: 0, width: w, height: h });
        const img = await pngImage(png);
        ctx.drawImage(img, 0, 0, img.width, img.height, Math.round(tx * dpr), Math.round(ty * dpr), Math.round(w * dpr), Math.round(h * dpr));
      }
    }
  } finally {
    shade.remove();
  }
  return canvas;
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), type, q));
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

async function pdfPagesOf(artifactId: string, b: ArtboardItem): Promise<PdfPage[]> {
  // 3x, as Claude's (an app screen that fills the window: enough for a 2550 px wide page, 1x to 3x),
  // lower when the picture would be past the largest one.
  const want = b.expand === "fill" ? Math.min(3, Math.max(1, Math.ceil(2550 / b.w))) : 3;
  const scale = [want, 2, 1].find((s) => s <= want && pngFits(b.w, b.h, s)) ?? 1;
  const pic = await captureBoard(artifactId, b, scale);
  // The page's text and links, laid over each PDF page as Claude's are (none when the artboard
  // isn't on screen to measure).
  const layer = await ask<{ lines: PdfText[]; links: PdfLink[] }>(frameFor(b.id), "textLayer").catch(() => null);
  const over = (top: number, height: number, k: number) => ({
    text: (layer?.lines ?? []).filter((l) => l.y + l.h / 2 >= top && l.y + l.h / 2 < top + height).map((l) => ({ ...l, x: l.x * k, y: (l.y - top) * k, w: l.w * k, h: l.h * k, size: l.size * k })),
    links: (layer?.links ?? []).filter((l) => l.y + l.h / 2 >= top && l.y + l.h / 2 < top + height).map((l) => ({ ...l, x: l.x * k, y: (l.y - top) * k, w: l.w * k, h: l.h * k })),
  });
  if (b.print === "fixed") {
    const jpeg = await bytesOf(await toBlob(pic, "image/jpeg", 0.9));
    return [{ jpeg, px: { w: pic.width, h: pic.height }, pt: { w: b.w * 0.75, h: b.h * 0.75 }, ...over(0, b.h, 0.75) }];
  }
  const paper = paperOf(b);
  const pages: PdfPage[] = [];
  for (const s of flowSlices(b.w, b.h, paper)) {
    const c = document.createElement("canvas");
    c.width = pic.width;
    c.height = Math.round((PAPER[paper].px.h / PAPER[paper].px.w) * b.w * scale);
    const ctx = c.getContext("2d");
    if (!ctx) continue;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(pic, 0, Math.round(s.y * scale), pic.width, Math.round(s.h * scale), 0, 0, pic.width, Math.round(s.h * scale));
    pages.push({ jpeg: await bytesOf(await toBlob(c, "image/jpeg", 0.9)), px: { w: c.width, h: c.height }, pt: PAPER[paper].pt, ...over(s.y, s.h, PAPER[paper].pt.w / b.w) });
  }
  return pages;
}

async function pick(name: string, ext: string, label: string): Promise<string | null> {
  return saveDialog({ defaultPath: name, filters: [{ name: label, extensions: [ext] }] }).catch(() => null);
}

/** The page without the editor's tags, as an export holds it: its component instances become
 *  their components' markup, so it shows the same outside the app. */
async function pageHtml(b: ArtboardItem): Promise<string> {
  const html = await boardPage(boardKey(b)).catch(() => "");
  const doc = designSnapshot().doc;
  if (!doc) return html;
  return expandInstances(html, async (name) => {
    const c = componentNamed(doc, name);
    return c ? boardPage(boardKey(c)).catch(() => null) : null;
  });
}

/** The pictures a page uses from the design's `assets/` (as an artboard shows them, or as the
 *  canvas keeps them), and the page with them as `assets/<name>`, so an export carries them. */
export function pageAssets(html: string): { html: string; names: string[] } {
  const names = new Set<string>();
  const out = html.replace(/(?:[a-z]+:\/\/[^/"'\s]+)?\/__nyxs\/artifact\/[^/"'\s]+\/assets\/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)/g, (_, name: string) => {
    names.add(name);
    return `assets/${name}`;
  });
  for (const m of out.matchAll(/["'(]assets\/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)/g)) names.add(m[1]);
  return { html: out, names: [...names] };
}

/** The files of a design's `assets/` as zip entries (any that can't be read are left out). */
async function assetFiles(artifactId: string, names: Iterable<string>, prefix = "assets/"): Promise<{ name: string; base64: string }[]> {
  const files = [];
  for (const name of new Set(names)) {
    const data = await invoke<string>("nyxs_artifact_asset_read", { id: artifactId, name }).catch(() => null);
    if (data) files.push({ name: `${prefix}${name}`, base64: data });
  }
  return files;
}

/** A standalone SVG showing the page (its markup in a foreignObject), as "Copy as SVG". */
async function svgOf(b: ArtboardItem): Promise<string> {
  const html = await pageHtml(b);
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${b.w}" height="${b.h}" viewBox="0 0 ${b.w} ${b.h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${styles}</style>${body}</div></foreignObject></svg>`;
}

/** Puts text on the clipboard as its own type and as plain text (plain only where the type isn't
 *  supported). */
async function copyTyped(type: string, text: string): Promise<void> {
  const supports = typeof ClipboardItem !== "undefined" && (!("supports" in ClipboardItem) || (ClipboardItem as unknown as { supports: (t: string) => boolean }).supports(type));
  if (supports) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ [type]: new Blob([text], { type }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      return;
    } catch {
      // Falls back to plain text below.
    }
  }
  await navigator.clipboard.writeText(text);
}

/**
 * Runs an export and returns the line to show for it (or null when the user cancelled). PNGs and
 * PDFs are pictures taken from the screen; HTML and the project are the pages themselves.
 */
export async function exportBoards(o: { kind: ExportKind; boards: ArtboardItem[]; artifactId: string; doc?: DesignDoc; name?: string; element?: Rect; elementId?: string; format?: "png" | "jpeg"; scale?: number; t: Record<string, string> }): Promise<string | null> {
  const { kind, artifactId, t } = o;
  const boards = kind === "allPdf" || kind === "allPng" || kind === "selectedPdf" ? readingOrder(o.boards) : o.boards;
  const b = boards[0];
  if (!b) return t.nothingToExport;
  const docName = fileName(o.name ?? "", "Design");
  const saved = (path: string) => t.savedName.replace("{name}", baseName(path));
  try {
    if (kind === "copyHtml") {
      // The artboard writes its computed look on the copy (Claude's markup mode); a page that isn't
      // on screen falls back to its source.
      const frame = frameFor(b.id);
      const html = (frame ? await (o.elementId ? ask<string>(frame, "action", { target: o.elementId, name: "copyHtml" }) : ask<string>(frame, "markup")).catch(() => null) : null) ?? (await pageHtml(b));
      await copyTyped("text/html", html);
      return t.copiedAsHtml;
    }
    if (kind === "copySvg") {
      // A real SVG drawn from the artboard (boxes, text lines, pictures), as Claude's dom-to-svg.
      const frame = frameFor(b.id);
      const svg = (frame ? await (o.elementId ? ask<string>(frame, "action", { target: o.elementId, name: "copySvg" }) : ask<string>(frame, "svg")).catch(() => null) : null) ?? (await svgOf(b));
      await copyTyped("image/svg+xml", svg);
      return t.copiedAsSvg;
    }
    if (kind === "copyPng") {
      const pic = await captureBoard(artifactId, b, 2, o.element);
      const blob = await toBlob(pic, "image/png");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return t.copiedAsPng;
    }
    if (kind === "element") {
      // An element of an artboard, as Claude's Export section: PNG or JPEG (0.92), 0.5×–4×.
      const format = o.format ?? "png";
      const scale = o.scale ?? 2;
      const path = await pick(`${fileName(b.title)}-element.${format === "jpeg" ? "jpg" : "png"}`, format === "jpeg" ? "jpg" : "png", format.toUpperCase());
      if (!path) return null;
      const pic = await captureBoard(artifactId, b, scale, o.element);
      await invoke("nyxs_artifact_save_bytes", { path, data: b64(await bytesOf(await toBlob(pic, format === "jpeg" ? "image/jpeg" : "image/png", format === "jpeg" ? 0.92 : undefined))) });
      return saved(path);
    }
    if (kind === "png1" || kind === "png2" || kind === "elementPng1" || kind === "elementPng2") {
      const scale = kind.endsWith("2") ? 2 : 1;
      const element = kind.startsWith("element");
      const path = await pick(element ? `${fileName(b.title)}-element.png` : `${fileName(b.title)}@${scale}x.png`, "png", "PNG");
      if (!path) return null;
      const pic = await captureBoard(artifactId, b, scale, kind.startsWith("element") ? o.element : undefined);
      await invoke("nyxs_artifact_save_bytes", { path, data: b64(await bytesOf(await toBlob(pic, "image/png"))) });
      return saved(path);
    }
    if (kind === "pdf" || kind === "allPdf" || kind === "selectedPdf") {
      const list = kind === "pdf" ? [b] : boards;
      const path = await pick(kind === "pdf" ? `${fileName(b.title)}.pdf` : kind === "selectedPdf" ? `${docName}-selection.pdf` : `${docName}.pdf`, "pdf", "PDF");
      if (!path) return null;
      const pages: PdfPage[] = [];
      for (const x of list) pages.push(...(await pdfPagesOf(artifactId, x)));
      await invoke("nyxs_artifact_save_bytes", { path, data: b64(buildPdf(pages.slice(0, 100 * list.length))) });
      return saved(path);
    }
    if (kind === "allPng") {
      const path = await pick(`${docName}-png.zip`, "zip", "ZIP");
      if (!path) return null;
      // 2x, as Claude's, unless one of them would be past the largest PNG.
      const scale = boards.every((x) => pngFits(x.w, x.h, 2)) ? 2 : 1;
      const used = new Set<string>();
      const files = [];
      for (const x of boards) {
        const pic = await captureBoard(artifactId, x, scale);
        files.push({ name: unique(fileName(x.title), "png", used), base64: b64(await bytesOf(await toBlob(pic, "image/png"))) });
      }
      await invoke("nyxs_artifact_save_zip", { path, files });
      return saved(path);
    }
    if (kind === "html") {
      const path = await pick(`${fileName(b.title)}-html.zip`, "zip", "ZIP");
      if (!path) return null;
      const page = pageAssets(await pageHtml(b));
      await invoke("nyxs_artifact_save_zip", { path, files: [{ name: "index.html", text: page.html }, ...(await assetFiles(artifactId, page.names))] });
      return saved(path);
    }
    if (kind === "project") {
      const path = await pick(`${docName}-project.zip`, "zip", "ZIP");
      if (!path) return null;
      const doc = o.doc;
      const files: ({ name: string; text: string } | { name: string; base64: string })[] = [];
      const used = new Set<string>();
      const assets = new Set<string>();
      for (const page of doc?.pages ?? []) {
        const folder = fileName(page.name, "Page");
        for (const x of readingOrder(page.items.filter((i): i is ArtboardItem => i.kind === "artboard"))) {
          const html = pageAssets(await pageHtml(x));
          html.names.forEach((n) => assets.add(n));
          // A page sits in its page's folder: its pictures are one level up.
          files.push({ name: `${folder}/${unique(fileName(x.title), "html", used)}`, text: html.html.replace(/(["'(])assets\//g, "$1../assets/") });
        }
        for (const i of page.items) if (i.kind === "shape" && i.src?.startsWith("assets/")) assets.add(i.src.slice("assets/".length));
      }
      if (doc) files.push({ name: "design.json", text: JSON.stringify(doc, null, 2) });
      files.push(...(await assetFiles(artifactId, assets)));
      await invoke("nyxs_artifact_save_zip", { path, files });
      return saved(path);
    }
  } catch (e) {
    console.warn("[design] export failed:", e);
    // What failed, as Claude's errors by kind.
    return kind.includes("df") || kind === "pdf" ? t.exportPdfFailed : kind === "html" ? t.exportHtmlFailed : kind === "project" ? t.exportProjectFailed : kind.startsWith("copy") ? t.copyFailed : t.exportPngFailed;
  }
  return null;
}
