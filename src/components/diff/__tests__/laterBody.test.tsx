// @vitest-environment jsdom
// A new file past the first ones: its text is read when it's shown.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiffFile } from "../parse";

const disk = vi.hoisted(() => ({ text: null as string | null, wait: null as Promise<void> | null }));
vi.mock("@/lib/ipc", async (real) => ({
  ...(await real<typeof import("@/lib/ipc")>()),
  invoke: async (cmd: string) => {
    if (cmd !== "agent_new_file_text") return null;
    const now = disk.text;
    await disk.wait;
    return now;
  },
}));
const { LaterBody } = await import("../LaterBody");
const { loadSettings } = await import("../settings");

const file = (later: string): DiffFile => ({ path: "src/new.ts", added: 2, removed: 0, hunks: [], missing: false, later });
const body = (f: DiffFile) => <LaterBody file={f} settings={loadSettings()} workspace="C:/p" tooLarge={<p>too large</p>} />;
const shown = () => [...document.querySelectorAll(".group\\/line")].map((r) => r.lastElementChild?.textContent);
afterEach(() => { cleanup(); disk.wait = null; });

describe("LaterBody", () => {
  it("shows the file's lines, and the new ones once they are read, without a blank in between", async () => {
    disk.text = "uno\ndos";
    const view = render(body(file("1")));
    await waitFor(() => expect(shown()).toEqual(["uno", "dos"]));
    let read = () => {};
    disk.text = "uno\ntres\n";
    disk.wait = new Promise((done) => { read = done; });
    view.rerender(body(file("2")));
    expect(shown()).toEqual(["uno", "dos"]);
    await act(async () => { read(); });
    await waitFor(() => expect(shown()).toEqual(["uno", "tres"]));
  });

  it("holds the file's height until then, and says when there is nothing to show", async () => {
    disk.text = null;
    const { container } = render(body(file("1")));
    expect((container.firstElementChild as HTMLElement).style.height).toBe("72px");
    expect(await screen.findByText("too large")).toBeTruthy();
  });
});
