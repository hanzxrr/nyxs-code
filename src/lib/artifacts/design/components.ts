// Components, as Claude's: an artboard marked as a component is placed in other artboards with
// `<dc-import name="Its title" prop="value">`. Its page fills `{{prop}}` with the instance's
// attributes, or with the defaults in `<script type="application/json" data-props>`. The pages
// draw instances themselves (agent/artifact_components.js); this file is what the editor needs:
// finding a component, its props, detaching an instance and expanding instances for an export.

import { MAIN_BOARD_ID, type ArtboardItem, type DesignDoc } from "./model";

export const INSTANCE_TAG = "dc-import";

/** Attributes of an instance that aren't props. */
const NOT_PROPS = new Set(["name", "style", "class", "id"]);

export type PropValue = string | number | boolean;

export interface PropSpec {
  name: string;
  kind: "text" | "number" | "boolean" | "color" | "enum";
  default: PropValue;
  options?: string[];
}

export interface ComponentSource {
  /** The page's own styles (its `<style>` tags). */
  css: string;
  /** Its body's markup, `{{prop}}` still unfilled. */
  body: string;
  props: PropSpec[];
}

export const componentBoards = (doc: DesignDoc): ArtboardItem[] => doc.pages.flatMap((p) => p.items.filter((i): i is ArtboardItem => i.kind === "artboard" && !!i.component));

/** The component an instance names (by its artboard's title, as Claude's by file name). */
export const componentNamed = (doc: DesignDoc, name: string): ArtboardItem | undefined => componentBoards(doc).find((b) => b.title === name);

/** The page an artboard keeps its markup in. */
export const boardKey = (b: ArtboardItem) => (b.source === "main" ? MAIN_BOARD_ID : b.id);

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\()/i;

/** Reads a component's page: its styles, its markup and its props (the defaults first, then
 *  every other `{{name}}` it uses, as text). */
export function readComponent(html: string): ComponentSource {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let defaults: Record<string, unknown> = {};
  const data = doc.querySelector('script[type="application/json"][data-props]');
  if (data) {
    try {
      const v = JSON.parse(data.textContent || "{}");
      if (v && typeof v === "object" && !Array.isArray(v)) defaults = v as Record<string, unknown>;
    } catch {
      /* a broken props block: the placeholders still count */
    }
    data.remove();
  }
  const css = [...doc.querySelectorAll("style")]
    .map((s) => {
      const text = s.textContent || "";
      s.remove();
      return text;
    })
    .join("\n");
  doc.querySelectorAll("script").forEach((s) => s.remove());
  const body = doc.body?.innerHTML.trim() ?? "";
  const props: PropSpec[] = [];
  for (const [raw, v] of Object.entries(defaults)) {
    const name = raw.toLowerCase();
    if (NOT_PROPS.has(name) || props.some((p) => p.name === name)) continue;
    if (Array.isArray(v) && v.length) props.push({ name, kind: "enum", default: String(v[0]), options: v.map(String) });
    else if (typeof v === "boolean") props.push({ name, kind: "boolean", default: v });
    else if (typeof v === "number") props.push({ name, kind: "number", default: v });
    else if (typeof v === "string") props.push({ name, kind: COLOR.test(v.trim()) ? "color" : "text", default: v });
  }
  for (const m of body.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)) {
    const name = m[1].toLowerCase();
    if (!NOT_PROPS.has(name) && !props.some((p) => p.name === name)) props.push({ name, kind: "text", default: "" });
  }
  return { css, body, props };
}

/** An instance's props as its attributes set them. */
export function instanceProps(attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) if (!NOT_PROPS.has(k) && !k.startsWith("data-")) out[k] = v;
  return out;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The component's markup with `{{prop}}` filled from `values`, then the defaults. */
export function fillProps(src: ComponentSource, values: Record<string, string>): string {
  return src.body.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, raw: string) => {
    const name = raw.toLowerCase();
    if (name in values) return escapeHtml(values[name]);
    const spec = src.props.find((p) => p.name === name);
    return spec ? escapeHtml(String(spec.default)) : "";
  });
}

/** Splits CSS into its top-level rules, keeping each block's braces. */
function splitRules(css: string): { prelude: string; block: string }[] {
  const out: { prelude: string; block: string }[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    let depth = 0;
    let j = open;
    for (; j < css.length; j++) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}" && --depth === 0) break;
    }
    out.push({ prelude: css.slice(i, open).trim(), block: css.slice(open + 1, j) });
    i = j + 1;
  }
  return out;
}

/**
 * The component's CSS kept inside one element: `html`, `body` and `:root` become that element,
 * every other selector is looked for inside it; `@media`/`@supports` are scoped inside, and
 * `@keyframes`/`@font-face` are kept as they are.
 */
export function scopeCss(css: string, scope: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return splitRules(clean)
    .map(({ prelude, block }) => {
      if (/^@(media|supports|container|layer)\b/i.test(prelude)) return `${prelude}{${scopeCss(block, scope)}}`;
      if (prelude.startsWith("@")) return `${prelude}{${block}}`;
      const sel = prelude
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const root = /^(?::root|html|body|:host)\b/i;
          if (root.test(s)) {
            const rest = s.replace(/^(?::root|html|body|:host)\b\s*(?:(?::root|html|body)\b\s*)?/i, "").trim();
            return rest ? `${scope} ${rest.replace(/^>\s*/, "> ")}` : scope;
          }
          return `${scope} ${s}`;
        })
        .join(", ");
      return `${sel}{${block}}`;
    })
    .join("\n");
}

/** What a detached instance becomes: the component's markup, filled, in a box holding its own
 *  styles (scoped to it) and the instance's own style and class. */
export function detachedHtml(name: string, src: ComponentSource, attrs: Record<string, string>): string {
  const key = Math.random().toString(36).slice(2, 8);
  const scope = `[data-instance-of="${name.replace(/"/g, "")}"][data-k="${key}"]`;
  const css = src.css.trim() ? `<style>${scopeCss(src.css, scope)}</style>` : "";
  const keep = ["style", "class", "id"].map((k) => (attrs[k] ? ` ${k}="${escapeHtml(attrs[k])}"` : "")).join("");
  return `<div data-instance-of="${escapeHtml(name)}" data-k="${key}"${keep}>${css}${fillProps(src, instanceProps(attrs))}</div>`;
}

/**
 * A page with its instances detached, for an export that leaves the app (HTML, SVG): `page`
 * reads a component's markup by its name, or gives null for one that doesn't exist. Components
 * placed inside components are expanded too, a few levels deep, never into themselves.
 */
export async function expandInstances(html: string, page: (name: string) => Promise<string | null>, depth = 0, seen: string[] = []): Promise<string> {
  if (depth > 4 || !html.includes(`<${INSTANCE_TAG}`)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const found = [...doc.querySelectorAll(INSTANCE_TAG)];
  if (!found.length) return html;
  for (const el of found) {
    const name = el.getAttribute("name") || "";
    const markup = name && !seen.includes(name) ? await page(name) : null;
    if (markup == null) continue;
    const src = readComponent(await expandInstances(markup, page, depth + 1, [...seen, name]));
    const attrs: Record<string, string> = {};
    for (const a of [...el.attributes]) attrs[a.name] = a.value;
    const parsed = new DOMParser().parseFromString(`<body>${detachedHtml(name, src, attrs)}</body>`, "text/html").body;
    el.replaceWith(...[...parsed.childNodes].map((n) => doc.importNode(n, true)));
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype}${doctype ? "\n" : ""}${doc.documentElement.outerHTML}`;
}
