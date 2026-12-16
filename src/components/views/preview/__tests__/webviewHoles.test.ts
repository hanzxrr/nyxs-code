// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { backdropAlpha, isClickCatcher, mayCoverPage } from "../webviewHoles";

describe("isClickCatcher", () => {
  const layer = (style: string, html = "") => {
    const el = document.createElement("div");
    el.setAttribute("style", `position: fixed; inset: 0; ${style}`);
    el.innerHTML = html;
    document.body.append(el);
    return el;
  };

  it("sees a menu's invisible click-outside layer as covering nothing", () => {
    expect(isClickCatcher(layer(""))).toBe(true);
    expect(isClickCatcher(layer("background-color: rgba(0, 0, 0, 0)"))).toBe(true);
  });

  it("keeps anything that draws over the page as covering it", () => {
    expect(isClickCatcher(layer("background-color: rgba(0, 0, 0, 0.3)"))).toBe(false);
    expect(isClickCatcher(layer("background-color: rgb(20, 20, 20)"))).toBe(false);
    expect(isClickCatcher(layer("", "<span>Settings</span>"))).toBe(false);
  });
});

describe("backdropAlpha", () => {
  it("reads the alpha in the forms a browser computes", () => {
    expect(backdropAlpha(["rgba(0, 0, 0, 0.3)"])).toBe(0.3);
    expect(backdropAlpha(["oklab(0 0 0 / 0.3)"])).toBe(0.3);
    expect(backdropAlpha(["color(srgb 0 0 0 / 30%)"])).toBe(0.3);
  });

  it("stacks dialogs opened over each other", () => {
    expect(backdropAlpha(["rgba(0, 0, 0, 0.3)", "rgba(0, 0, 0, 0.3)"])).toBe(0.51);
  });

  it("treats no dialog or a clear backdrop as no dimming", () => {
    expect(backdropAlpha([])).toBe(0);
    expect(backdropAlpha(["rgba(0, 0, 0, 0)", "transparent"])).toBe(0);
  });
});

describe("mayCoverPage", () => {
  /** The changes a body-wide observer sees while `act` runs, as the hooks observe them. */
  const recordsOf = async (act: () => void) => {
    const seen: MutationRecord[][] = [];
    const mo = new MutationObserver((r) => seen.push(r));
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    act();
    await Promise.resolve();
    mo.disconnect();
    return seen.flat();
  };

  it("ignores a spinner restyling itself and the reply being written", async () => {
    document.body.innerHTML = `<span data-webview-inert><span id="dot"></span></span><div data-webview-inert><p id="reply">Hi</p></div>`;
    const dot = document.getElementById("dot")!;
    const reply = document.getElementById("reply")!;
    const records = await recordsOf(() => {
      for (let i = 0; i < 60; i++) dot.style.opacity = String(i / 60);
      reply.append(document.createElement("span"));
      reply.firstChild!.textContent = "Hi there";
    });
    expect(records.length).toBeGreaterThan(60);
    expect(mayCoverPage(records)).toBe(false);
  });

  it("still sees a dialog opening, a menu changing and a hole inside an inert part", async () => {
    document.body.innerHTML = `<div id="bar"></div><div data-webview-inert><div data-webview-hole><i id="item"></i></div></div>`;
    expect(mayCoverPage(await recordsOf(() => document.body.append(document.createElement("div"))))).toBe(true);
    expect(mayCoverPage(await recordsOf(() => { document.getElementById("bar")!.className = "open"; }))).toBe(true);
    expect(mayCoverPage(await recordsOf(() => { document.getElementById("item")!.style.width = "40px"; }))).toBe(true);
  });
});
