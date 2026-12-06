import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clipText, mirrorDesignClip, pasteSource, resetClipForTests, setDesignClip } from "@/lib/artifacts/design/clipboard";

const clip = { kind: "html", html: "<p>Hola</p>" } as const;

describe("what a paste takes: the design's copy or what was copied outside since", () => {
  beforeEach(() => {
    resetClipForTests();
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => {}) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("takes the outside with nothing copied in the design", () => {
    expect(pasteSource({ text: "", hasImage: true })).toBe("outside");
  });

  it("takes the copy while the system clipboard holds its text", async () => {
    setDesignClip(clip);
    await mirrorDesignClip(clip.html);
    expect(pasteSource({ text: "<p>Hola</p>", hasImage: false })).toBe("clip");
  });

  it("takes a picture or text copied outside after it", async () => {
    setDesignClip(clip);
    await mirrorDesignClip(clip.html);
    expect(pasteSource({ text: "", hasImage: true })).toBe("outside");
    expect(pasteSource({ text: "otra cosa", hasImage: false })).toBe("outside");
  });

  it("takes the copy for a while when its text couldn't reach the system clipboard", () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) } });
    setDesignClip(clip);
    void mirrorDesignClip(clip.html);
    const now = Date.now();
    expect(pasteSource({ text: "", hasImage: true }, now)).toBe("clip");
    expect(pasteSource({ text: "", hasImage: true }, now + 31_000)).toBe("outside");
  });

  it("keeps the mirror when the same copy moves on for a second paste", async () => {
    setDesignClip(clip);
    await mirrorDesignClip(clip.html);
    setDesignClip({ ...clip }, true);
    expect(pasteSource({ text: "<p>Hola</p>", hasImage: false })).toBe("clip");
  });

  it("puts artboard titles and note text on the system clipboard", () => {
    const items = [
      { kind: "artboard", id: "a", title: "Portada", x: 0, y: 0, w: 1, h: 1 },
      { kind: "note", id: "n", text: "Idea", x: 0, y: 0, w: 1, h: 1 },
    ] as unknown as Parameters<typeof clipText>[0];
    expect(clipText(items)).toBe("Portada\nIdea");
  });
});
