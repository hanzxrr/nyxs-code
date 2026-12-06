import { describe, expect, it } from "vitest";
import { pageContents } from "@/lib/artifacts/design/pageText";
import type { Page } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const page = (boards: number, notes: number) =>
  ({
    id: "p1",
    name: "Flows",
    items: [
      ...Array.from({ length: boards }, (_, i) => ({ kind: "artboard", id: `b${i}` })),
      ...Array.from({ length: notes }, (_, i) => ({ kind: "note", id: `n${i}` })),
    ],
  }) as unknown as Page;

describe("what a page holds, for deleting it", () => {
  it("says it in words, one or many, artboards and other objects", () => {
    expect(pageContents(page(0, 0), t)).toBeNull();
    expect(pageContents(page(1, 0), t)).toEqual({ what: "artboard", many: false });
    expect(pageContents(page(3, 0), t)).toEqual({ what: "3 artboards", many: true });
    expect(pageContents(page(0, 1), t)).toEqual({ what: "one object", many: false });
    expect(pageContents(page(2, 1), t)).toEqual({ what: "2 artboards and one other object", many: true });
    const msg = t.deletePageWhat.replace("{what}", pageContents(page(2, 3), t)!.what).replace("{undoKey}", "Ctrl+Z");
    expect(msg).toBe("Its 2 artboards and 3 other objects will be deleted too. Undo (Ctrl+Z) brings them back until the editor reloads.");
  });
});
