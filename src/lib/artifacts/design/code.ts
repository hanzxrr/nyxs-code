// The Code tab's text of an element, as Claude's: its inline CSS as `prop: value;` lines, then
// its attributes as `@name: value`; and that text read back, or the first line that fails.

import type { ElementInfo } from "./boardBridge";

/** Attributes the Code tab leaves out: the editor's own and the style (shown as CSS lines). */
const HIDDEN = (k: string) => k.startsWith("data-dc") || k.startsWith("data-sc") || k === "style";

/** The element's CSS and attributes as text: `prop: value;` per line, then `@attr: value`. */
export function codeOf(el: ElementInfo): string {
  const css = el.inline
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(":");
      return `${s.slice(0, i).trim()}: ${s.slice(i + 1).trim()};`;
    });
  const attrs = Object.entries(el.attrs)
    .filter(([k]) => !HIDDEN(k))
    .map(([k, v]) => `@${k}: ${v}`);
  return [...css, ...(attrs.length ? ["", ...attrs] : [])].join("\n");
}

/** Why a line can't be read, as Claude's messages (the tab words them in the user's language). */
export type CodeError =
  | "expectedNameValue"
  | "attrNotHere"
  | "scriptSrc"
  | "openingBrace"
  | "closingBrace"
  | "html"
  | "missingValue"
  | "parenOrQuote"
  | "closingParen"
  | "bracket"
  | "semicolon"
  | "backslash"
  | "comment"
  | "urlQuotes"
  | "duplicate";

/** Whether an attribute is the tab's to keep, so a missing one is removed (not the editor's). */
export const codeOwnsAttr = (k: string) => !HIDDEN(k);

/** Reads the field back: the inline style and the attributes, or the first line that fails. */
export function parseCode(text: string, tag = ""): { css: string; attrs: Record<string, string> } | { error: CodeError; line: number; name?: string } {
  const css: string[] = [];
  const attrs: Record<string, string> = {};
  const seen = new Set<string>();
  const lines = text.split("\n");
  for (let n = 0; n < lines.length; n++) {
    const fail = (error: CodeError, name?: string) => ({ error, line: n + 1, ...(name ? { name } : {}) });
    let line = lines[n].trim();
    if (line.includes("/*")) {
      if (!line.includes("*/", line.indexOf("/*") + 2)) return fail("comment");
      line = line.replace(/\/\*.*?\*\//g, "").trim();
    }
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("@")) {
      const i = line.indexOf(":");
      if (i < 2) return fail("expectedNameValue");
      const name = line.slice(1, i).trim();
      if (/^on/i.test(name) || name === "srcdoc" || name === "style") return fail("attrNotHere", name);
      if (name === "src" && tag === "script") return fail("scriptSrc");
      if (seen.has(`@${name}`)) return fail("duplicate", `@${name}`);
      seen.add(`@${name}`);
      attrs[name] = line.slice(i + 1).trim();
      continue;
    }
    if (line.includes("{")) return fail("openingBrace");
    if (line.includes("}")) return fail("closingBrace");
    if (/<[a-z/!]/i.test(line)) return fail("html");
    if (line.includes("\\")) return fail("backslash");
    const i = line.indexOf(":");
    if (i < 1) return fail("expectedNameValue");
    const name = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).replace(/;\s*$/, "").trim();
    if (!value) return fail("missingValue");
    // One declaration per line: a semicolon inside the value means two.
    if (value.replace(/(["'])(?:(?!\1).)*\1|\([^)]*\)/g, "").includes(";")) return fail("semicolon");
    const open = (value.match(/\(/g) ?? []).length;
    const close = (value.match(/\)/g) ?? []).length;
    if (close > open) return fail("closingParen");
    if (open !== close || (value.match(/"/g) ?? []).length % 2 || (value.match(/'/g) ?? []).length % 2) return fail("parenOrQuote");
    if ((value.match(/\[/g) ?? []).length !== (value.match(/\]/g) ?? []).length) return fail("bracket");
    if (/url\(\s*[^'"\s)][^)]*[\s(][^)]*\)/i.test(value)) return fail("urlQuotes");
    if (seen.has(name)) return fail("duplicate", name);
    seen.add(name);
    css.push(`${line.slice(0, i).trim()}: ${value}`);
  }
  return { css: css.join("; "), attrs };
}
