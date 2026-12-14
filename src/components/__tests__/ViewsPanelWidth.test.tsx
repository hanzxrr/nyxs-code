// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ViewsPanel } from "@/components/ViewsPanel";
import { accountKey } from "@/lib/accountScope";

const panel = (chatId: string | undefined, open = true) => (
  <div>
    <div />
    <ViewsPanel open={open} views={["plan"]} onCloseView={() => {}} plan="" workspace="D:/p" previews={[]} chatId={chatId} />
  </div>
);
const widthOf = (c: HTMLElement) => c.querySelector("aside")?.style.width;

function dragTo(c: HTMLElement, width: number) {
  fireEvent.mouseDown(c.querySelector("[data-panel-resize]")!);
  fireEvent.mouseMove(document, { clientX: window.innerWidth - width });
  fireEvent.mouseUp(document);
}

describe("the side panel's width", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("innerWidth", 2000);
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("is each session's own: resizing it in one leaves the other's, also after a reload", () => {
    localStorage.setItem(accountKey("nyxs.viewsWidth"), "800");
    const { container, rerender, unmount } = render(panel("a"));
    // The width saved before each session had its own.
    expect(widthOf(container)).toBe("800px");
    rerender(panel("b"));
    expect(widthOf(container)).toBe("800px");
    dragTo(container, 1100);
    expect(widthOf(container)).toBe("1100px");
    // "a" was never resized, and still keeps the width it was seen with.
    rerender(panel("a"));
    expect(widthOf(container)).toBe("800px");
    dragTo(container, 700);
    rerender(panel("b"));
    expect(widthOf(container)).toBe("1100px");

    unmount();
    const again = render(panel("a"));
    expect(widthOf(again.container)).toBe("700px");
    again.rerender(panel("b"));
    expect(widthOf(again.container)).toBe("1100px");
  });

  it("starts a new session with the last width chosen, and keeps it when the session is created", () => {
    const { container, rerender } = render(panel("a"));
    dragTo(container, 900);
    rerender(panel(undefined));
    expect(widthOf(container)).toBe("900px");
    dragTo(container, 1000);
    rerender(panel("new"));
    expect(widthOf(container)).toBe("1000px");
    rerender(panel("a"));
    expect(widthOf(container)).toBe("900px");
    dragTo(container, 650);
    rerender(panel("new"));
    expect(widthOf(container)).toBe("1000px");
  });

  it("doesn't stretch the next session when this one fills the window", () => {
    const { container, rerender } = render(panel("a"));
    dragTo(container, 800);
    rerender(panel("b"));
    dragTo(container, 1900);
    expect(widthOf(container)).toBe("1620px");
    rerender(panel("a"));
    fireEvent(window, new Event("resize"));
    expect(widthOf(container)).toBe("800px");
  });

  const resizeWindow = (width: number) => {
    vi.stubGlobal("innerWidth", width);
    fireEvent(window, new Event("resize"));
  };

  it.each([
    ["with room for part of it", 1400, "1020px"],
    ["down to the panel's minimum", 900, "600px"],
  ])("comes back after the window shrinks and grows again, %s", (_, small, shrunk) => {
    const { container } = render(panel("a"));
    dragTo(container, 1150);
    resizeWindow(small);
    expect(widthOf(container)).toBe(shrunk);
    // A click on the edge there chooses nothing.
    fireEvent.mouseDown(container.querySelector("[data-panel-resize]")!);
    fireEvent.mouseUp(document);
    resizeWindow(2000);
    expect(widthOf(container)).toBe("1150px");
  });

  it("opens in a small window and takes its own width once there is room, not all of it", () => {
    localStorage.setItem(accountKey("nyxs.viewsWidth"), "1150");
    vi.stubGlobal("innerWidth", 1400);
    const { container } = render(panel("a"));
    expect(widthOf(container)).toBe("1020px");
    resizeWindow(2000);
    expect(widthOf(container)).toBe("1150px");
  });

  it("keeps filling the room when it was dragged to the end", () => {
    const { container } = render(panel("a"));
    dragTo(container, 1900);
    resizeWindow(1400);
    expect(widthOf(container)).toBe("1020px");
    resizeWindow(2000);
    expect(widthOf(container)).toBe("1620px");
  });
});
