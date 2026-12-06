// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ArtboardFrame } from "@/components/artifacts/design/ArtboardFrame";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design;
const item = { id: "b1", kind: "artboard", title: "Home", x: 0, y: 0, w: 390, h: 844, source: "board" } as ArtboardItem;

describe("an artboard's frame", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("says it couldn't load when its page answers nothing, and tries again", async () => {
    vi.useFakeTimers();
    const { container } = render(<ArtboardFrame artifactId="d1" item={item} nonce={0} tool="select" inert={false} />);
    const first = container.querySelector("iframe")!;
    fireEvent.load(first);
    await act(async () => {
      vi.advanceTimersByTime(4100);
    });
    expect(screen.getByRole("alert").textContent).toContain(t.artboardLoadFailed);
    fireEvent.click(screen.getByRole("button", { name: t.retry }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelector("iframe")).not.toBe(first);
  });
});
