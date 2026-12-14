import { describe, expect, it } from "vitest";
import { orderPanelTabs } from "@/lib/panelTabs";
import { chordLabel } from "@/lib/keyBindings";

describe("the order of the side panel's tabs", () => {
  it("keeps the ones there where they are, and puts a new one last whatever its view", () => {
    const order = ["preview:a", "files", "terminal:1"];
    expect(orderPanelTabs(order, ["preview:a", "preview:b", "files", "terminal:1"])).toEqual(["preview:a", "files", "terminal:1", "preview:b"]);
    expect(orderPanelTabs(order, ["preview:a", "terminal:1"])).toEqual(["preview:a", "terminal:1"]);
  });

  it("puts a page opened from another right after it", () => {
    expect(orderPanelTabs(["preview:a", "preview:b", "files"], ["preview:a", "preview:c", "preview:b", "files"])).toEqual(["preview:a", "preview:c", "preview:b", "files"]);
  });

  it("gives a view's tabs the place its name held until it said them, and back", () => {
    expect(orderPanelTabs(["preview", "files"], ["preview:a", "preview:b", "files"])).toEqual(["preview:a", "preview:b", "files"]);
    expect(orderPanelTabs(["files", "preview:a", "terminal:1"], ["preview", "files", "terminal:1"])).toEqual(["files", "preview", "terminal:1"]);
  });
});

describe("a shortcut beside a menu's item", () => {
  it("is written with the Mac's symbols there", () => {
    expect(chordLabel("Ctrl+Shift+D", true)).toBe("⇧⌘D");
    expect(chordLabel("Ctrl+`", true)).toBe("⌘`");
    expect(chordLabel("Ctrl+Shift+D", false)).toBe("Ctrl+Shift+D");
  });
});
