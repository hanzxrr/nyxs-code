// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { focusRegion, nextRegion, regionsIn } from "@/lib/artifacts/design/regions";

function editor() {
  document.body.innerHTML = `
    <div id="root" tabindex="-1" data-design-region="3" data-design-region-self>
      <div id="top" data-design-region="1"><button id="pages">Page 1</button></div>
      <div id="tools" data-design-region="5"><button id="sel" aria-pressed="false">Select</button><button id="hand" aria-pressed="true">Hand</button></div>
      <aside id="panel" data-design-region="6"><input id="w" /></aside>
    </div>`;
  return document.getElementById("root")!;
}

describe("F6 between the editor's regions", () => {
  it("goes through the regions in order, from the innermost one holding the keyboard", () => {
    const root = editor();
    const regions = regionsIn(root);
    expect(regions.map((r) => r.id)).toEqual(["top", "root", "tools", "panel"]);
    expect(nextRegion(regions, document.getElementById("pages"), 1)?.id).toBe("root");
    expect(nextRegion(regions, root, 1)?.id).toBe("tools");
    expect(nextRegion(regions, document.getElementById("w"), 1)?.id).toBe("top");
    expect(nextRegion(regions, document.getElementById("pages"), -1)?.id).toBe("panel");
  });

  it("gives a region's pressed control the keyboard, or its first one, and the canvas itself", () => {
    const root = editor();
    focusRegion(document.getElementById("tools")!);
    expect(document.activeElement?.id).toBe("hand");
    focusRegion(document.getElementById("panel")!);
    expect(document.activeElement?.id).toBe("w");
    focusRegion(root);
    expect(document.activeElement).toBe(root);
  });
});
