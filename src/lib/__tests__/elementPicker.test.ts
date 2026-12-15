// @vitest-environment jsdom
// The element picker the page bridge draws (src-tauri/src/agent/preview_agent.js).
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, expect, it } from "vitest";

type Bridge = Window & {
  __nyxsPickStart: (hint?: string[] | null) => string;
  __nyxsPickStop: () => string;
  __nyxsPickTake: () => { selector?: string; measured?: boolean } | null;
  __nyxsPickAlt: (on: boolean) => void;
};
const w = window as unknown as Bridge;

const boxes: Record<string, [number, number, number, number]> = {
  card: [100, 100, 400, 200],
  title: [120, 130, 200, 60],
  button: [350, 130, 80, 60],
};
const rect = (x: number, y: number, width: number, height: number) =>
  ({ left: x, top: y, width, height, right: x + width, bottom: y + height, x, y, toJSON: () => ({}) });

// The picker's tree is closed to the page, so the test keeps it as it's made.
let tree: ShadowRoot | null = null;

beforeAll(() => {
  Element.prototype.getBoundingClientRect = function () { return rect(...(boxes[this.id] ?? [0, 0, 1000, 800])); };
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) { return (tree = attach.call(this, init)); };
  // The bridge fetches the page's /favicon.ico when it loads. A real request answered after the
  // file's jsdom was gone failed CI with "window is not defined"; this one ends at once.
  (window as unknown as { fetch: unknown }).fetch = () => Promise.reject(new Error("no network in tests"));
  new Function(readFileSync("src-tauri/src/agent/preview_agent.js", "utf8"))();
});

afterEach(() => {
  w.__nyxsPickStop();
  document.body.innerHTML = "";
});

const over = (id: string, altKey = false) => {
  document.getElementById(id)?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, altKey }));
};
const host = () => document.documentElement.querySelector(":scope > [aria-hidden='true']");
const words = () => [...(tree?.querySelectorAll("*") ?? [])].filter((e) => !e.childElementCount && e.textContent).map((e) => e.textContent);
const card = () => {
  document.body.innerHTML = '<div id="card"><h1 id="title">Hi</h1><button id="button">Go</button></div>';
};

it("names the element under the mouse and says how to measure it", () => {
  card();
  w.__nyxsPickStart(["Hold ", "Alt", " to measure"]);
  over("title");
  expect(host()).toBeTruthy();
  expect(words()).toEqual(["h1#title", "Hold ", "Alt", " to measure"]);
});

it("measures the element against its neighbour and its parent while Alt is held", () => {
  card();
  w.__nyxsPickStart(["Hold ", "Alt", " to measure"]);
  over("title", true);
  // Left and top to the card, right to the button, bottom to the card, and its size.
  expect(words()).toEqual(["h1#title", "20", "30", "30", "110", "200 × 60"]);
  expect(w.__nyxsPickTake()).toEqual({ measured: true });
  w.__nyxsPickAlt(false);
  expect(words()).toEqual(["h1#title"]);
});

it("hands over the element clicked and takes its drawing away", () => {
  card();
  w.__nyxsPickStart(null);
  over("button");
  document.getElementById("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(w.__nyxsPickTake()).toMatchObject({ selector: "button#button" });
  expect(host()).toBeNull();
});
