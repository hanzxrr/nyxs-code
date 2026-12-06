/** Whether an artboard's page runs code of its own: scripts, `on…` handlers, `javascript:` links. */
export function hasCode(html: string): boolean {
  return /<script[\s>]/i.test(html) || /\son[a-z]+\s*=/i.test(html) || /(href|src)\s*=\s*["']?\s*javascript:/i.test(html);
}

/** The page without its code (pasted from a canvas not trusted): no scripts, handlers or
 *  `javascript:` links; the rest as it was. */
export function stripCode(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script").forEach((s) => s.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name) || ((a.name === "href" || a.name === "src") && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    }
  });
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
