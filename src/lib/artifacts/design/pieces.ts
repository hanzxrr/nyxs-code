import type { CanvasItem } from "./model";

/** The page of a loose piece (an element dragged out of an artboard): the artboard's own head,
 *  so its fonts and styles still apply, and the element alone on a clear ground. */
export function piecePage(sourceHtml: string, elementHtml: string): string {
  const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(sourceHtml)?.[1] ?? "";
  // The element's styles may hang off the page's own selectors (body, html); the ground stays clear.
  return `<!doctype html>\n<html>\n<head>${head}\n<style data-nyxs-piece>html,body{margin:0;padding:0;background:transparent!important;overflow:hidden}</style>\n</head>\n<body>${elementHtml}</body>\n</html>\n`;
}

/** A loose piece's name: its kind ("Div", "Img") and a number not taken yet. */
export function pieceTitle(label: string, items: CanvasItem[]): string {
  const base = (label.trim() || "Piece").replace(/^./, (c) => c.toUpperCase());
  const taken = new Set(items.filter((i) => i.kind === "artboard").map((i) => (i as { title: string }).title));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
