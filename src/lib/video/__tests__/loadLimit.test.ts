import { describe, expect, it } from "vitest";
import { loadLimit } from "../../../../src-tauri/resources/video-template/nyxs/engine/loadLimit";

describe("how long fonts and scenes may take to load", () => {
  it("is a minute, or as long as the render waits for a frame when that's more", () => {
    expect(loadLimit(undefined)).toBe(60_000);
    expect(loadLimit({})).toBe(60_000);
    expect(loadLimit({ remotion_puppeteerTimeout: 30_000 })).toBe(60_000);
    expect(loadLimit({ remotion_puppeteerTimeout: 180_000 })).toBe(180_000);
  });
});
