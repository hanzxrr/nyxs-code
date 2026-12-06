const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "TITLE", "HEAD", "NOSCRIPT", "TEMPLATE"]);

/** Where each element of a saved page sits under <body>, as the artboard's engine names it
 *  (`sig`): each level's tag and index among same-tag siblings, scripts and styles not counted. */
export function sourceSigs(html: string): Set<string> {
  const out = new Set<string>();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (parent: Element, prefix: string) => {
    const seen = new Map<string, number>();
    for (const el of Array.from(parent.children)) {
      if (SKIP.has(el.tagName)) continue;
      const n = seen.get(el.tagName) ?? 0;
      seen.set(el.tagName, n + 1);
      const sig = `${prefix}${prefix ? "/" : ""}${el.tagName.toLowerCase()}${n}`;
      out.add(sig);
      walk(el, sig);
    }
  };
  walk(doc.body, "");
  return out;
}

/** An element the page's scripts drew: not in the saved page, and not added by the editor. */
export function drawnByCode(el: { sig?: string; made?: boolean }, sigs: Set<string> | null): boolean {
  return !!sigs && !!el.sig && !el.made && !sigs.has(el.sig);
}
