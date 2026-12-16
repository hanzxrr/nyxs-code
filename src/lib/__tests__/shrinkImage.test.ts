// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const { invoke } = await import("@tauri-apps/api/core");
const { shrinkDataUrl } = await import("@/lib/turnInput");

const big = `data:image/jpeg;base64,${Buffer.alloc(200_000, 7).toString("base64")}`;

describe("shrinkDataUrl", () => {
  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.mocked(invoke).mockReset();
  });

  it("leaves a picture under the limit as it is", async () => {
    expect(await shrinkDataUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("has Rust shrink it, sending and getting bytes", async () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    vi.mocked(invoke).mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff]).buffer);
    expect(await shrinkDataUrl(big, 1000)).toBe("data:image/jpeg;base64,/9j/");
    const [cmd, body, options] = vi.mocked(invoke).mock.calls[0];
    expect(cmd).toBe("nyxs_shrink_image");
    expect((body as Uint8Array).length).toBe(200_000);
    expect(options).toEqual({ headers: { "x-max-bytes": "1000" } });
  });
});
