import { describe, expect, it, vi } from "vitest";
import type { ToolDetail } from "@/lib/toolDetail";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => true) }));
vi.mock("@/lib/settingsRuntime", () => ({ getMergedSnapshot: () => ({}) }));
vi.mock("@/lib/previewControl", () => ({ reloadPreviewFile: () => false }));

const { autoOpenTarget, createAutoOpener, autoOpenEnabled } = await import("@/lib/autoOpenFiles");
const { setBrowserPrefs } = await import("@/lib/browserPrefs");

const WS = "D:/project";
const ended = (name: string, detail: string): ToolDetail => ({ name, detail, endedAt: 1 });

describe("autoOpenTarget", () => {
  it.each(["index.html", "page.htm", "a.png", "b.JPG", "c.jpeg", "d.gif", "e.webp", "f.svg", "report.pdf", "clip.mp4", "clip.webm", "clip.mov"])(
    "opens %s",
    (file) => {
      expect(autoOpenTarget(ended("Write", file), WS)).toBe(`${WS}/${file}`);
    },
  );

  it.each(["src/app.ts", "notes.md", "data.json", "style.css", "song.mp3"])("leaves %s alone", (file) => {
    expect(autoOpenTarget(ended("Write", file), WS)).toBeNull();
  });

  it("counts every write tool, and only once it has ended", () => {
    for (const name of ["Write", "Edit", "MultiEdit", "WritePdf"]) expect(autoOpenTarget(ended(name, "a.html"), WS)).not.toBeNull();
    expect(autoOpenTarget(ended("Read", "a.html"), WS)).toBeNull();
    expect(autoOpenTarget({ name: "Write", detail: "a.html" }, WS)).toBeNull();
  });

  it("keeps an absolute path as it is", () => {
    expect(autoOpenTarget(ended("Write", "C:\\out\\chart.svg"), WS)).toBe("C:\\out\\chart.svg");
    expect(autoOpenTarget(ended("Write", "/tmp/chart.svg"), WS)).toBe("/tmp/chart.svg");
  });
});

describe("createAutoOpener", () => {
  const setup = (over: { reload?: (p: string) => boolean; enabled?: () => boolean; exists?: () => Promise<boolean> } = {}) => {
    const open = vi.fn();
    const feed = createAutoOpener("chat", WS, { open, exists: async () => true, enabled: () => true, reload: () => false, ...over });
    return { open, feed };
  };

  it("opens a page the agent wrote", async () => {
    const { open, feed } = setup();
    await feed("t1", ended("Write", "site/index.html"));
    expect(open).toHaveBeenCalledWith(`${WS}/site/index.html`);
  });

  it("opens nothing when turned off", async () => {
    const { open, feed } = setup({ enabled: () => false });
    await feed("t1", ended("Write", "index.html"));
    expect(open).not.toHaveBeenCalled();
  });

  it("counts a tool call once however often its detail comes", async () => {
    const { open, feed } = setup();
    await feed("t1", ended("Write", "index.html"));
    await feed("t1", ended("Write", "index.html"));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("reloads a file already open instead of opening it again", async () => {
    const shown = new Set<string>();
    const open = vi.fn((p: string) => shown.add(p));
    const reload = vi.fn((p: string) => shown.has(p));
    const feed = createAutoOpener("chat", WS, { open, reload, exists: async () => true, enabled: () => true });
    for (const id of ["t1", "t2", "t3"]) await feed(id, ended("Edit", "index.html"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("opens nothing for a write that left no file", async () => {
    const { open, feed } = setup({ exists: async () => false });
    await feed("t1", ended("Write", "index.html"));
    expect(open).not.toHaveBeenCalled();
  });
});

describe("autoOpenEnabled", () => {
  it("follows the setting, on by default", () => {
    expect(autoOpenEnabled()).toBe(true);
    setBrowserPrefs({ autoOpenFiles: false });
    expect(autoOpenEnabled()).toBe(false);
    setBrowserPrefs({ autoOpenFiles: true });
  });
});
