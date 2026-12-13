import { artifactById } from "@/lib/artifacts/artifactStore";
import { ask } from "@/lib/artifacts/design/boardBridge";
import { boardPage, createBoardPage, editDesign } from "@/lib/artifacts/design/designStore";
import { contains } from "@/lib/artifacts/design/geometry";
import { MAIN_BOARD_ID, newId, type ArtboardItem, type NoteItem, type ShapeItem } from "@/lib/artifacts/design/model";
import { mapItems } from "@/lib/artifacts/design/ops";
import { toCanvas } from "@/lib/artifacts/design/viewport";
import { parseArtifactLink } from "@/lib/artifacts/artifactLinks";
import { assetUrl, isPicture, MAX_PLACED, pictureSize, placedSize, readDataUrl, saveAsset, isVideo, videoSize } from "@/lib/artifacts/design/assets";
import { frameFor } from "@/lib/artifacts/design/frames";
import { piecePage, pieceTitle } from "@/lib/artifacts/design/pieces";
import type { ElementDrop } from "./types";
import type { DesignScope } from "./scope";

// The system clipboard read as it is (Ctrl+Shift+V): its pictures, else its text.
export async function pasteSystemClipboard(env: Pick<DesignScope, "placeFiles" | "pasteText" | "flash" | "t">) {
  const { placeFiles, pasteText, flash, t } = env;
  try {
    const entries = await navigator.clipboard.read();
    const files: File[] = [];
    let text = "";
    for (const entry of entries) {
      const pic = entry.types.find((ty) => ty.startsWith("image/"));
      if (pic) {
        const blob = await entry.getType(pic);
        files.push(new File([blob], `image.${pic.slice(6).replace(/\W.*$/, "") || "png"}`, { type: pic }));
      } else if (!text && entry.types.includes("text/plain")) text = await (await entry.getType("text/plain")).text();
    }
    if (files.length) return void (await placeFiles(files, {}));
    if (text.trim()) return pasteText(text);
    flash(t.clipboardEmpty);
  } catch {
    flash(t.clipboardUnreadable);
  }
}

// Pictures dropped or pasted: on the canvas each is a piece of its own size
// (48–1200 px wide), several offset by 24 px; on an artboard each is placed in its page where
// it was dropped, as wide as it is but at most 60 % of the artboard (48 px at least), inside
// it, several offset by 24 px. A video plays on its own, over and over, without sound. At
// most 6 at once.
export async function placeFilesOnCanvas(files: File[], where: { board?: string; at?: { x: number; y: number } }, env: Pick<DesignScope, "page" | "flash" | "t" | "boards" | "playing" | "artifactId" | "insertIntoBoard" | "size" | "view" | "roomFor" | "setSel">) {
  const { page, flash, t, boards, playing, artifactId, insertIntoBoard, size, view, roomFor, setSel } = env;
  if (!page) return;
  const pictures = files.filter((f) => isPicture(f) || isVideo(f));
  if (!pictures.length) return flash(t.notAPicture);
  if (pictures.length > MAX_PLACED) flash(t.placingFirst.replace("{count}", String(MAX_PLACED)));
  const chosen = pictures.slice(0, MAX_PLACED);
  const board = where.board ? boards.find((b) => b.id === where.board) : undefined;
  if (board?.locked) return flash(t.lockedArtboard);
  if (board && playing.includes(board.id)) return flash(t.nothingAddedPlaying.replace("{edit}", t.edit));
  try {
    if (board) {
      const center = where.at ?? { x: board.x + board.w / 2, y: board.y + board.h / 2 };
      for (const [n, f] of chosen.entries()) {
        const src = await saveAsset(artifactId, f);
        const video = isVideo(f);
        // Small pictures go in the page itself, so it stays whole when exported; videos never.
        const url = video || src.startsWith("data:") || f.size > 1_500_000 ? assetUrl(artifactId, src).replace(/^https?:\/\/[^/]+|^[a-z]+:\/\/[^/]+/, "") : await readDataUrl(f);
        const natural = (await (video ? videoSize : pictureSize)(assetUrl(artifactId, src)).catch(() => null)) ?? { w: 320, h: 240 };
        const w = Math.round(Math.min(natural.w || 320, Math.max(48, board.w * 0.6)));
        const h = Math.round(w * ((natural.h || 240) / (natural.w || 320)));
        const x = Math.max(board.x, Math.min(board.x + board.w - w, center.x - w / 2 + n * 24));
        const y = Math.max(board.y, Math.min(board.y + board.h - h, center.y - h / 2 + n * 24));
        const alt = (f.name.replace(/\.[^.]+$/, "") || t.droppedImage).replace(/[&"<>]/g, (ch) => `&#${ch.charCodeAt(0)};`);
        const html = video
          ? `<video data-dc-drop src="${url}" autoplay loop muted playsinline style="width:${w}px;height:auto"></video>`
          : `<img data-dc-drop src="${url}" alt="${alt}" style="width:${w}px;height:auto">`;
        await insertIntoBoard(board, html, x, y);
      }
      return;
    }
    const at = where.at ?? { x: (size.w / 2 - view.x) / view.zoom, y: (size.h / 2 - view.y) / view.zoom };
    const placed: ShapeItem[] = [];
    for (const [n, f] of chosen.entries()) {
      const src = await saveAsset(artifactId, f);
      const video = isVideo(f);
      const box = placedSize(await (video ? videoSize : pictureSize)(assetUrl(artifactId, src)));
      placed.push({ kind: "shape", shape: video ? "video" : "image", id: newId(video ? "video" : "image"), src, alt: f.name.replace(/\.[^.]+$/, ""), color: "default", x: Math.round(at.x - box.w / 2 + n * 24), y: Math.round(at.y - box.h / 2 + n * 24), w: box.w, h: box.h, ...(video ? { autoplay: true, loop: true } : {}) });
    }
    if (!roomFor(placed.length)) return;
    editDesign((d) => mapItems(d, page.id, (list) => [...list, ...placed]));
    setSel({ items: placed.map((i) => i.id), el: null });
  } catch {
    flash(t.pictureNotAdded);
  }
}

// Text from another app: a paragraph after the selected element, or text on the canvas.
export function pasteAsNote(text: string, env: Pick<DesignScope, "page" | "sel" | "cmd" | "size" | "view" | "roomFor" | "setSel">) {
  const { page, sel, cmd, size, view, roomFor, setSel } = env;
  if (!page) return;
  const clean = text.replace(/\r\n?/g, "\n").trim().slice(0, 5000);
  if (!clean) return;
  if (sel.el) {
    const p = document.createElement("p");
    p.textContent = clean;
    void cmd.elAction("paste", p.outerHTML);
    return;
  }
  const at = { x: (size.w / 2 - view.x) / view.zoom, y: (size.h / 2 - view.y) / view.zoom };
  // A link to an artifact pastes as its card (640 × 112), named and badged as the artifact is.
  const linked = parseArtifactLink(clean);
  if (linked) {
    if (!roomFor(1)) return;
    const a = artifactById(linked.id);
    const card: ShapeItem = { kind: "shape", id: newId("shape"), shape: "link", x: Math.round(at.x - 320), y: Math.round(at.y - 56), w: 640, h: 112, color: "default", href: clean, title: a?.name.slice(0, 120), linkKind: a?.type };
    editDesign((d) => mapItems(d, page.id, (list) => [...list, card]));
    setSel({ items: [card.id], el: null });
    return;
  }
  const n: NoteItem = { kind: "note", id: newId("note"), style: "title1", x: Math.round(at.x - 120), y: Math.round(at.y), w: 240, h: 30, text: clean, size: 24, color: "default", fill: "default" };
  if (!roomFor(1)) return;
  editDesign((d) => mapItems(d, page.id, (list) => [...list, n]));
  setSel({ items: [n.id], el: null });
}

// Dropped out of its artboard: onto another artboard (moved or, with Alt, copied there), or
// onto the canvas as a loose piece.
export async function dropElementOut(d: ElementDrop, env: Pick<DesignScope, "vpRef" | "doc" | "view" | "boards" | "playing" | "flash" | "t" | "items" | "effectivePage" | "setSel">) {
  const { vpRef, doc, view, boards, playing, flash, t, items, effectivePage, setSel } = env;
  const r = vpRef.current?.getBoundingClientRect();
  if (!r || !doc) return;
  const p = toCanvas(view, d.sx - r.left, d.sy - r.top);
  const src = boards.find((b) => b.id === d.board);
  const onto = [...boards].reverse().find((b) => b.id !== d.board && contains(b, { x: p.x, y: p.y, w: 0, h: 0 }));
  const removeOriginal = () => (d.copy ? Promise.resolve() : ask(frameFor(d.board), "action", { target: d.elId, name: "delete" }));
  if (onto) {
    if (playing.includes(onto.id)) return flash(t.dropOnPlaying.replace("{edit}", t.edit));
    if (onto.locked) return flash(t.lockedUnlockFirst);
    const placedId = await ask<string>(frameFor(onto.id), "insert", { html: d.styled ?? d.html, x: Math.round(p.x - onto.x - d.ox), y: Math.round(p.y - onto.y - d.oy) });
    if (!placedId) return;
    await removeOriginal();
    return flash((d.copy ? t.copiedTo : t.movedTo).replace("{artboard}", onto.title));
  }
  const sourceHtml = src ? await boardPage(src.source === "main" ? MAIN_BOARD_ID : src.id).catch(() => "") : "";
  const piece: ArtboardItem = {
    kind: "artboard",
    id: newId("board"),
    source: "board",
    title: pieceTitle(d.label, items),
    x: Math.round(p.x - d.ox),
    y: Math.round(p.y - d.oy),
    w: Math.max(8, Math.round(d.w)),
    h: Math.max(8, Math.round(d.h)),
    print: "fixed",
    frameless: true,
  };
  await createBoardPage(piece.id, piecePage(sourceHtml, d.html));
  editDesign((dd) => mapItems(dd, effectivePage, (list) => [...list, piece]));
  await removeOriginal();
  setSel({ items: [piece.id], el: null });
  flash(d.copy ? t.copiedOntoCanvas : t.movedOntoCanvas);
}
