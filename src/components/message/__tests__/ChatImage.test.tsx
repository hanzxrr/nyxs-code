// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { invoke } from "@/lib/ipc";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => new ArrayBuffer(4)) }));
// jsdom has no blobs' addresses.
const blobs: Blob[] = [];
URL.createObjectURL = (b: Blob | MediaSource) => {
  blobs.push(b as Blob);
  return `blob:nyxs/${blobs.length}`;
};

import { imagePath } from "@/lib/chatImagePath";
import { MarkdownText } from "../markdown";

describe("images in replies", () => {
  afterEach(cleanup);

  it("resolve paths absolute, relative to the project and file:// URLs", () => {
    expect(imagePath("D:\\out\\chart.png", "D:\\proj")).toBe("D:\\out\\chart.png");
    expect(imagePath("docs/shot.png", "D:\\proj")).toBe("D:\\proj\\docs\\shot.png");
    expect(imagePath("./a b.png", "/home/me/proj")).toBe("/home/me/proj/a b.png");
    expect(imagePath("file:///C:/Users/me/Pictures/cat%20one.jpg", null)).toBe("C:/Users/me/Pictures/cat one.jpg");
    expect(imagePath("relative.png", null)).toBeNull();
  });

  it("draw an image, not a link, for ![description](url)", () => {
    const { container } = render(<MarkdownText text={"Aquí está:\n\n![Logo de Nyxs](https://nyxs.dev/logo.png)"} />);
    // Until it has loaded, its skeleton holds the place and the picture waits unseen.
    expect(container.querySelector(".chat-image-skeleton")).toBeTruthy();
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://nyxs.dev/logo.png");
    expect(img.getAttribute("alt")).toBe("Logo de Nyxs");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keep plain links as links", () => {
    render(<MarkdownText text={"Ver [la guía](https://nyxs.dev/docs)"} />);
    expect(screen.getByRole("link", { name: "la guía" })).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("look again for a local picture that isn't on disk yet", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const read = vi.mocked(invoke);
    read.mockRejectedValueOnce({ message: "Couldn't open C:/Users/me/.gemini/brain/sunset.jpg: os error 2" });
    const { container } = render(<MarkdownText text={"![Atardecer](C:/Users/me/.gemini/brain/sunset.jpg)"} />);
    await vi.advanceTimersByTimeAsync(1300);
    await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toMatch(/^blob:nyxs\//));
    expect(read).toHaveBeenCalledWith("nyxs_chat_image_bytes", { path: "C:/Users/me/.gemini/brain/sunset.jpg" });
    expect(blobs.at(-1)?.type).toBe("image/jpeg");
    vi.useRealTimers();
  });
});
