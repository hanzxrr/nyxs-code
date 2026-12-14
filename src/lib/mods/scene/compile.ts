import {
  alignKeys, IDENTITY, multiply, numberAt, opsAt, opsMatrix, parseEasing, parseTransform, progressAt, stretch, Unsupported,
  type Easing, type Key, type Matrix, type Op, type Timing,
} from "./motion";

/**
 * Splits a theme's animated Svg into pieces that never change (a petal, a bough, the paper behind
 * everything) and how each one moves, so a canvas only has to place pictures. The browser draws
 * an animated Svg again from the start at every frame, with its hundreds of shapes: a scene kept
 * half a CPU core busy in a window nobody was touching (2026-12-14).
 *
 * What it can't do faithfully throws `Unsupported`, and the Svg stays as it was.
 */

type Keys = { transform?: Key<[Op[], Op[]]>[]; opacity?: Key<number>[] };
type Animation = Timing & Keys;

/** An element that moves, or holds others that do. `piece` is the picture it draws, if it's a leaf. */
export interface SceneNode {
  transform: Op[];
  /** What its transform turns around: a point, or a share of its own box. */
  origin: { x: number; y: number; share: boolean };
  opacity: number;
  animations: Animation[];
  piece: number | null;
  children: SceneNode[];
}

/** A picture to draw once: its markup without the size and the part of it to show, which the player knows. */
export interface Piece {
  inside: string;
  /** The most it is enlarged on its way, over the scene's own size. */
  scale: number;
}

export interface Scene {
  width: number;
  height: number;
  /** What's under everything that moves, as markup for `wrap`. */
  ground: string;
  nodes: SceneNode[];
  pieces: Piece[];
}

const SVG = "http://www.w3.org/2000/svg";
/** What draws nothing where it stands; others use it by its id. */
const DEFINITIONS = new Set(["defs", "lineargradient", "radialgradient", "pattern", "clippath", "mask", "filter", "symbol", "marker"]);
const NOT_DRAWN = new Set(["style", "title", "desc", "metadata"]);
/** On an element whose insides move, these would have to be worked out again at every frame. */
const ON_THE_WHOLE = ["clip-path", "mask", "filter"];
const MOVES_OTHERWISE = ["translate", "rotate", "scale", "offset-path"];
const MAX_NODES = 1500;
const MAX_PIECES = 160;

const serialize = (n: Node) => new XMLSerializer().serializeToString(n);

interface Rule {
  selector: string;
  weight: number;
  style: CSSStyleDeclaration;
}

/** Ids, then classes, then names: enough for the plain selectors a scene is written with. Of the
 *  pseudo-classes, the ones that only say where an element stands among the others. */
function weigh(selector: string): number {
  const plain = selector.replace(/:(first-child|last-child|only-child|nth-(last-)?child\([^()]*\)|(first|last|only)-of-type|nth-(last-)?of-type\([^()]*\))/g, ".pseudo");
  if (/[:(]/.test(plain)) throw new Unsupported(`the selector "${selector}"`);
  const count = (re: RegExp) => plain.match(re)?.length ?? 0;
  return count(/#[\w-]+/g) * 10_000 + count(/\.[\w-]+|\[[^\]]+\]/g) * 100 + count(/(^|[\s>+~])[a-z][\w-]*/gi);
}

function readSheet(text: string): { rules: Rule[]; keyframes: Map<string, CSSKeyframesRule> } {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(text);
  const rules: Rule[] = [];
  const keyframes = new Map<string, CSSKeyframesRule>();
  const read = (list: CSSRuleList) => {
    for (const r of list) {
      if (r instanceof CSSKeyframesRule) keyframes.set(r.name, r);
      else if (r instanceof CSSMediaRule) {
        if (window.matchMedia(r.conditionText).matches) read(r.cssRules);
      } else if (r instanceof CSSStyleRule) {
        for (const selector of split(r.selectorText)) rules.push({ selector: selector.trim(), weight: weigh(selector.trim()), style: r.style });
      } else throw new Unsupported(`"${r.cssText.slice(0, 40)}"`);
    }
  };
  read(sheet.cssRules);
  // A stable sort: of two that weigh the same, the last one written wins.
  return { rules: rules.sort((a, b) => a.weight - b.weight), keyframes };
}

const split = (list: string) => list.split(/,(?![^()]*\))/).map((s) => s.trim());

function share(text: string): number {
  const n = /^[+-]?[\d.]+%?$/.test(text.trim()) ? parseFloat(text) * (text.trim().endsWith("%") ? 0.01 : 1) : NaN;
  if (!Number.isFinite(n)) throw new Unsupported(`the opacity "${text}"`);
  return n;
}

function seconds(text: string): number {
  const m = /^([+-]?[\d.]+(?:e[+-]?\d+)?)(ms|s)$/i.exec(text);
  if (!m) throw new Unsupported(`the time "${text}"`);
  return Number(m[1]) * (m[2].toLowerCase() === "ms" ? 0.001 : 1);
}

/** What an element says of itself when nothing moves, for its animations to start from. `resolve`
 *  fills in the var()s, as the element sees them. `faded` is the paint its shape is all made of. */
interface Base {
  transform: Op[];
  opacity: number;
  resolve: (text: string) => string;
  faded: "fill-opacity" | "stroke-opacity" | null;
}

function readKeys(rule: CSSKeyframesRule, easing: Easing, base: Base): Keys {
  const transform: Key<Op[]>[] = [];
  const opacity: Key<number>[] = [];
  for (const k of rule.cssRules as unknown as Iterable<CSSKeyframeRule>) {
    let own = easing;
    const at = k.keyText.split(",").map((t) => (t.trim() === "from" ? 0 : t.trim() === "to" ? 1 : parseFloat(t) / 100));
    for (const name of k.style) {
      if (name === "animation-timing-function") own = parseEasing(base.resolve(k.style.getPropertyValue(name)));
      else if (name !== "transform" && name !== "opacity" && name !== base.faded) throw new Unsupported(`"${name}" in an animation`);
    }
    const solid = base.resolve(k.style.opacity || (base.faded && k.style.getPropertyValue(base.faded)) || "");
    for (const p of at) {
      if (k.style.transform) transform.push({ at: p, value: parseTransform(base.resolve(k.style.transform)), easing: own });
      if (solid) opacity.push({ at: p, value: share(solid), easing: own });
    }
  }
  const whole = <T,>(keys: Key<T>[], value: T) => {
    keys.sort((a, b) => a.at - b.at);
    // Without a first or a last key, it starts or ends as the element is by itself.
    if (keys[0].at > 0) keys.unshift({ at: 0, value, easing });
    if (keys[keys.length - 1].at < 1) keys.push({ at: 1, value, easing });
    return keys;
  };
  return {
    ...(transform.length ? { transform: alignKeys(whole(transform, base.transform)) } : {}),
    ...(opacity.length ? { opacity: whole(opacity, base.opacity) } : {}),
  };
}

export function compileScene(source: string): Scene {
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = doc.documentElement;
  if (root.localName !== "svg" || doc.querySelector("parsererror")) throw new Unsupported("markup that isn't an Svg");
  if (doc.querySelector("animate, animateTransform, animateMotion, set, foreignObject, switch, svg svg")) throw new Unsupported("an element only the browser can play");
  const box = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[0] || box[1] || box[2] <= 0 || box[3] <= 0) throw new Unsupported("its viewBox");
  if (root.getAttribute("preserveAspectRatio")?.trim() !== "xMidYMid slice") throw new Unsupported("a scene that doesn't fill the window");
  const [, , width, height] = box;

  const css = [...doc.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
  const { rules, keyframes } = readSheet(css);

  /** What an element ends up with, from its attributes, the sheet and its own style, in that order. */
  const looks = new Map<Element, CSSStyleDeclaration>();
  const lookOf = (el: Element): CSSStyleDeclaration => {
    let s = looks.get(el);
    if (!s) {
      s = document.createElement("i").style;
      const inline = document.createElement("i").style;
      inline.cssText = el.getAttribute("style") ?? "";
      for (const from of [...rules.filter((r) => el.matches(r.selector)).map((r) => r.style), inline]) {
        for (const name of from) {
          if (from.getPropertyPriority(name)) throw new Unsupported("!important");
          const value = from.getPropertyValue(name);
          // The parts of a shorthand with a var() in it read as nothing: it would pass for still.
          if (!value) throw new Unsupported(`a var() in a shorthand (${name})`);
          s.setProperty(name, value);
        }
      }
      looks.set(el, s);
    }
    return s;
  };
  const valueOf = (el: Element, name: string) => lookOf(el).getPropertyValue(name) || el.getAttribute(name) || "";
  /** The same, or what it takes from the nearest element around it that says. */
  const inherited = (el: Element, name: string): string => valueOf(el, name) || (el.parentElement ? inherited(el.parentElement, name) : "");
  const resolver = (el: Element) => function resolve(text: string, depth = 0): string {
    if (!text.includes("var(")) return text;
    if (depth > 8) throw new Unsupported("a var() that never ends");
    const filled = text.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_, name: string, otherwise?: string) => {
      const value = inherited(el, name) || otherwise;
      if (value === undefined || value === "") throw new Unsupported(`${name}, which nothing sets`);
      return value.trim();
    });
    return resolve(filled, depth + 1);
  };
  /** The one paint a lone shape is made of: fading that paint is then fading the shape. */
  const onlyPaint = (el: Element): Base["faded"] => {
    if (el.children.length) return null;
    const [filled, stroked] = [inherited(el, "fill") !== "none", !["", "none"].includes(inherited(el, "stroke"))];
    if (filled === stroked) return null;
    const name = filled ? "fill-opacity" : "stroke-opacity";
    // Its own still value is in the picture already; only one that is whole can be faded over it.
    return ["", "1"].includes(inherited(el, name)) ? name : null;
  };
  const isSet = (el: Element, name: string) => !["", "none", "normal"].includes(valueOf(el, name).trim());
  const drawn = (el: Element) => !DEFINITIONS.has(el.localName.toLowerCase()) && !NOT_DRAWN.has(el.localName.toLowerCase());
  const moves = (el: Element) => split(lookOf(el).animationName || "none").some((n) => n !== "none");

  const moving = new Set<Element>();
  for (const el of root.querySelectorAll("*")) {
    if (isSet(el, "mix-blend-mode")) throw new Unsupported("blending with what's behind");
    if (!moves(el)) continue;
    for (let up: Element | null = el.parentElement; up && up !== root; up = up.parentElement) if (!drawn(up)) throw new Unsupported("a shape in <defs> that moves");
    moving.add(el);
  }
  if (!moving.size) throw new Unsupported("nothing that moves");
  if (moves(root) || isSet(root, "transform") || isSet(root, "opacity")) throw new Unsupported("a moving <svg>");
  const holdsMoving = new Set<Element>();
  for (const el of moving) for (let up = el.parentElement; up && up !== root; up = up.parentElement) holdsMoving.add(up);

  // What every piece carries along: the sheet, with nothing moving, and the shapes used by their ids.
  const shared: string[] = [`<style>${escapeText(css)}\n*{animation:none!important}</style>`];
  const ids = new Set<string>();
  const collect = (el: Element) => {
    for (const c of el.children) {
      if (DEFINITIONS.has(c.localName.toLowerCase())) {
        shared.push(serialize(c));
        for (const d of [c, ...c.querySelectorAll("[id]")]) if (d.id) ids.add(d.id);
      } else collect(c);
    }
  };
  collect(root);
  for (const use of root.querySelectorAll("use")) {
    const to = use.getAttribute("href") ?? use.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? "";
    if (!to.startsWith("#") || !ids.has(to.slice(1))) throw new Unsupported("a <use> of a shape outside <defs>");
  }
  const common = shared.join("");
  // What the <svg> itself says of its shapes (a color, a class): on a group around every piece.
  const outer = doc.createElementNS(SVG, "g");
  for (const a of root.attributes) if (!/^(xmlns|viewBox|width|height|preserveAspectRatio|role|aria-|id$)/.test(a.name)) outer.setAttribute(a.name, a.value);
  const whole = (inside: string) => `${common}${opening(outer)}${inside}</g>`;

  const pieces: Piece[] = [];
  const known = new Map<string, number>();
  /** The elements as a picture of their own, inside their parents' colors but not their movement. */
  const piece = (els: Element[], scale: number, freed: boolean): number => {
    let inside = els
      .map((el) => {
        const copy = el.cloneNode(true) as Element;
        if (freed) free(copy);
        return serialize(copy);
      })
      .join("");
    for (let up = els[0].parentElement; up && up !== root; up = up.parentElement) {
      const shell = up.cloneNode(false) as Element;
      free(shell);
      inside = `${opening(shell)}${inside}</${up.tagName}>`;
    }
    const at = known.get(inside);
    if (at !== undefined) {
      pieces[at].scale = Math.max(pieces[at].scale, scale);
      return at;
    }
    if (pieces.length >= MAX_PIECES) throw new Unsupported("more pieces than it's worth");
    known.set(inside, pieces.length);
    return pieces.push({ inside: whole(inside), scale }) - 1;
  };

  let count = 0;
  const node = (el: Element, above: Matrix, aboveScale: number): SceneNode => {
    if (++count > MAX_NODES) throw new Unsupported("more moving shapes than it's worth");
    const style = lookOf(el);
    for (const name of MOVES_OTHERWISE) if (style.getPropertyValue(name) && style.getPropertyValue(name) !== "none") throw new Unsupported(`"${name}"`);
    const resolve = resolver(el);
    const transform = parseTransform(resolve(style.transform || el.getAttribute("transform") || "none"));
    const opacity = share(resolve(valueOf(el, "opacity") || "1"));
    const animations = moving.has(el) ? readAnimations(style, keyframes, { transform, opacity, resolve, faded: onlyPaint(el) }) : [];
    const leaf = !holdsMoving.has(el);
    const placed = multiply(above, opsMatrix(transform));
    const grown = Math.max(1, ...animations.flatMap((a) => (a.transform ?? []).flatMap((k) => k.value.map((ops) => stretch(opsMatrix(ops))))));
    const n: SceneNode = { transform, origin: originOf(resolve(style.getPropertyValue("transform-origin") || "0px 0px"), style.getPropertyValue("transform-box"), leaf, width, height), opacity, animations, piece: null, children: [] };
    if (leaf) {
      n.piece = piece([el], Math.max(stretch(placed), aboveScale) * grown, true);
      return n;
    }
    for (const name of ON_THE_WHOLE) if (isSet(el, name)) throw new Unsupported(`a ${name} over shapes that move`);
    n.children = inside(el, placed, aboveScale * grown);
    // Fading a group isn't fading each of its shapes where they lie over one another.
    if ((opacity !== 1 || animations.some((a) => a.opacity)) && n.children.length > 1) throw new Unsupported("a group that fades as one");
    return n;
  };
  /** An element's children in order, with those that stay put gathered into as few pictures as can be. */
  function inside(el: Element, above: Matrix, aboveScale: number): SceneNode[] {
    const out: SceneNode[] = [];
    let run: Element[] = [];
    const settle = () => {
      if (run.length) out.push({ transform: [], origin: { x: 0, y: 0, share: false }, opacity: 1, animations: [], piece: piece(run, stretch(above) * aboveScale, false), children: [] });
      run = [];
    };
    for (const c of el.children) {
      if (!drawn(c)) continue;
      if (moving.has(c) || holdsMoving.has(c)) {
        settle();
        out.push(node(c, above, aboveScale));
      } else run.push(c);
    }
    settle();
    return out;
  }

  // The paper and whatever else lies under the first thing that moves: drawn once, on its own canvas.
  const shown = [...root.children].filter(drawn);
  const first = shown.findIndex((c) => moving.has(c) || holdsMoving.has(c));
  const ground = whole(shown.slice(0, first).map(serialize).join(""));
  for (const c of shown.slice(0, first)) c.remove();
  return { width, height, ground, nodes: inside(root, IDENTITY, 1), pieces };
}

/** An empty element's start tag. */
const opening = (el: Element) => serialize(el).replace(/\s*\/>$|><\/[^>]+>$/, ">");

/** Takes off an element what the player does with it. */
function free(el: Element): void {
  el.removeAttribute("transform");
  el.removeAttribute("opacity");
  el.setAttribute("style", `${el.getAttribute("style")?.replace(/animation[\w-]*\s*:[^;]*;?/g, "") ?? ""};transform:none!important;opacity:1!important`);
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

/** A part of the scene (x, y, width, height) as a whole Svg; `size` is its picture's, in pixels. */
export function wrap(inside: string, [x, y, w, h]: number[], size?: [number, number]): string {
  return `<svg xmlns="${SVG}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${x} ${y} ${w} ${h}" width="${size?.[0] ?? w}" height="${size?.[1] ?? h}" preserveAspectRatio="none">${inside}</svg>`;
}

function readAnimations(style: CSSStyleDeclaration, keyframes: Map<string, CSSKeyframesRule>, base: Base): Animation[] {
  const list = (name: string, otherwise: string) => split(base.resolve(style.getPropertyValue(name) || otherwise));
  const of = (values: string[], i: number) => values[i % values.length];
  const [durations, delays, counts] = [list("animation-duration", "0s"), list("animation-delay", "0s"), list("animation-iteration-count", "1")];
  const [directions, fills, easings] = [list("animation-direction", "normal"), list("animation-fill-mode", "none"), list("animation-timing-function", "ease")];
  if (list("animation-play-state", "running").some((s) => s !== "running")) throw new Unsupported("a paused animation");
  return split(style.animationName).flatMap((name, i) => {
    if (name === "none") return [];
    const rule = keyframes.get(name);
    const duration = seconds(of(durations, i));
    if (!rule || duration <= 0) return [];
    const times = of(counts, i);
    return [{
      duration,
      delay: seconds(of(delays, i)),
      iterations: times === "infinite" ? Infinity : Number(times),
      direction: of(directions, i) as Timing["direction"],
      fill: of(fills, i) as Timing["fill"],
      ...readKeys(rule, parseEasing(of(easings, i)), base),
    }];
  });
}

function originOf(origin: string, box: string, leaf: boolean, width: number, height: number): SceneNode["origin"] {
  const own = box === "fill-box";
  if (!own && box && box !== "view-box") throw new Unsupported(`transform-box: ${box}`);
  const words: Record<string, string> = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" };
  const parts = origin.trim().split(/\s+/).map((p) => words[p] ?? p);
  if (parts.length === 1) parts.push("50%");
  const read = (text: string, whole: number) => {
    const n = parseFloat(text);
    const share = text.endsWith("%");
    if (!Number.isFinite(n) || !/^[+-]?[\d.]+(px|%)?$/.test(text)) throw new Unsupported(`transform-origin: ${text}`);
    if (!own) return share ? (n / 100) * whole : n;
    if (!share && n !== 0) throw new Unsupported("a transform-origin in px of its own box");
    return n / 100;
  };
  // The box of a group whose shapes move isn't known until each frame.
  if (own && !leaf) throw new Unsupported("a group that turns around its own box");
  return { x: read(parts[0], width), y: read(parts[1], height), share: own };
}

/** Where a node is `t` seconds in, within its parent, and how solid. `box` is its picture's (x, y, w, h). */
export function nodeAt(n: SceneNode, t: number, box: number[] | null): { matrix: Matrix; opacity: number } {
  let ops = n.transform;
  let opacity = n.opacity;
  for (const a of n.animations) {
    const p = progressAt(a, t);
    if (p === null) continue;
    if (a.transform) ops = opsAt(a.transform, p);
    if (a.opacity) opacity = numberAt(a.opacity, p);
  }
  const m = opsMatrix(ops);
  const [x, y] = n.origin.share && box ? [box[0] + n.origin.x * box[2], box[1] + n.origin.y * box[3]] : [n.origin.x, n.origin.y];
  if (x || y) return { matrix: multiply(multiply([1, 0, 0, 1, x, y], m), [1, 0, 0, 1, -x, -y]), opacity };
  return { matrix: m, opacity };
}
