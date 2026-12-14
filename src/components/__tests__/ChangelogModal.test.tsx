// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangelogModal } from "@/components/ChangelogModal";
import { setLanguage } from "@/lib/i18n";

const list = vi.hoisted(() => ({ loads: 0, broken: false }));

vi.mock("@/lib/changelog", () => ({
  get CHANGELOG() {
    list.loads++;
    if (list.broken) throw new Error("Failed to fetch dynamically imported module");
    return [{ version: "9.9.9", date: "December 1, 2026", added: ["A new thing."] }];
  },
}));
vi.mock("@/lib/changelogTranslations", async (original) => ({
  ...(await original<typeof import("@/lib/changelogTranslations")>()),
  loadChangelogTranslation: async () => ({ "9.9.9": { added: ["Una cosa nueva."] } }),
}));

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeAll(() => setLanguage("es-ES"));
beforeEach(() => Object.assign(list, { loads: 0, broken: false }));
afterEach(cleanup);

describe("What's new", () => {
  it("loads its list when it opens, and shows it translated", async () => {
    const onClose = vi.fn();
    const view = render(<ChangelogModal open={false} onClose={onClose} />);
    await settle();
    expect(list.loads).toBe(0);
    expect(screen.queryByRole("dialog")).toBeNull();

    view.rerender(<ChangelogModal open onClose={onClose} />);
    await settle();
    expect(screen.getByRole("dialog").textContent).toContain("Una cosa nueva.");
    expect(screen.getByText("1 de diciembre de 2026")).toBeTruthy();

    // Kept for the next time.
    view.rerender(<ChangelogModal open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<ChangelogModal open onClose={onClose} />);
    expect(screen.getByRole("dialog").textContent).toContain("9.9.9");
    await settle();
    expect(list.loads).toBe(1);
  });

  it("says so when the list can't be loaded, can be closed, and loads it on Retry", async () => {
    list.broken = true;
    const onClose = vi.fn();
    const view = render(<ChangelogModal open onClose={onClose} />);
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Failed to fetch");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.rerender(<ChangelogModal open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();

    // Opened again, it tries again by itself.
    view.rerender(<ChangelogModal open onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await settle();
    expect(screen.getByRole("alert")).toBeTruthy();

    list.broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("Una cosa nueva.");
  });

  it("is the only part of the app that uses the list, and never at start-up", () => {
    const src = path.resolve(import.meta.dirname, "../..");
    const users = fs
      .readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"))
      .filter((f) => /^(import|export) (?!type\b).*from "(@\/lib|\.|\.\.)\/changelog"/m.test(fs.readFileSync(path.join(src, f), "utf8")));
    expect(users).toEqual([]);
  });
});
