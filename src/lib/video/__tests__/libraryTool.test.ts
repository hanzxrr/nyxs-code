import { describe, expect, it } from "vitest";
import { LIBRARY_SECTIONS, libraryListing } from "@/lib/video/libraryTool";
import { CAPTION_STYLE_IDS } from "@/lib/video/captionStyles";

describe("the library's captions section", () => {
  it("is one of the sections the agent can list", () => {
    expect(LIBRARY_SECTIONS).toContain("captions");
  });

  it("lists every style by id, with the tool that applies it and what it fits", async () => {
    const text = await libraryListing({ section: "captions" }, "en-US");
    expect(text).toContain("captions {clip_id, style}");
    for (const id of CAPTION_STYLE_IDS) expect(text, id).toContain(id);
    expect(text).toContain("neon (");
    expect(text).toContain("glowing pink");
  });

  it("filters by the style's name in the user's language", async () => {
    const es = await libraryListing({ section: "captions", query: "máquina" }, "es-ES");
    expect(es).toContain("typewriter");
    expect(es).not.toContain("serif (");
  });
});
