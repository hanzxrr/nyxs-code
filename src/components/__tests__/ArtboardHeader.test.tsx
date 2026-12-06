// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ArtboardHeader } from "@/components/artifacts/design/ArtboardHeader";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const board = (over: Partial<ArtboardItem> = {}) => ({ id: "b1", kind: "artboard", title: "Detail", x: 0, y: 0, w: 390, h: 844, ...over }) as ArtboardItem;
const noop = () => {};

function header(props: Partial<Parameters<typeof ArtboardHeader>[0]> = {}) {
  return render(
    <ArtboardHeader
      board={board()}
      view={{ x: 0, y: 0, zoom: 0.2 }}
      selected={false}
      playing={false}
      isCover={false}
      selectedCount={1}
      onSelect={noop}
      onDragStart={noop}
      onRename={noop}
      onMenu={noop}
      onExpand={noop}
      onPlay={noop}
      onStop={noop}
      onTweaks={noop}
      onExport={noop}
      t={t}
      {...props}
    />,
  );
}

describe("ArtboardHeader", () => {
  afterEach(cleanup);

  it("renames on a double press of the title, which the drag's pointer capture would send to the canvas", () => {
    const onRename = vi.fn();
    const onDragStart = vi.fn();
    header({ onRename, onDragStart });
    const title = screen.getByRole("button", { name: t.artboardLabel.replace("{title}", "Detail") });
    // jsdom has no PointerEvent: a MouseEvent named pointerdown carries the button.
    const press = () => fireEvent(title, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    vi.useFakeTimers();
    press();
    press();
    vi.runAllTimers();
    vi.useRealTimers();
    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it("is as wide as the artboard, a container whose chips step out before the title", () => {
    const { container } = header();
    const band = container.firstElementChild as HTMLElement;
    expect(band.style.width).toBe("78px");
    expect(band.className).toContain("@container/hdr");
    // Not hovered nor selected: the chips take no room.
    const tweaks = screen.getByRole("button", { name: t.tweaksForArtboard.replace("{title}", "Detail") });
    expect(tweaks.className).toContain("hidden");
    expect(tweaks.className).toContain("@max-[5.625rem]/hdr");
  });

  it("drops Open full window on a prototype, whose Play loses its word first", () => {
    header({ board: board({ interactive: true }), selected: true });
    expect(screen.queryByRole("button", { name: t.openFullWindowTitle.replace("{title}", "Detail") })).toBeNull();
    const play = screen.getByRole("button", { name: t.playPrototype.replace("{title}", "Detail") });
    expect(play.className).toContain("@max-[3.75rem]/hdr");
    expect(play.querySelector("span")?.className).toBe("@max-[5.25rem]/hdr:hidden");
  });

  it("shows a red error notice with the first error, and a Tweaks chip that says it hides them when open", () => {
    const onErrors = vi.fn();
    header({ selected: true, errors: 2, firstError: "ReferenceError: boom", onErrors, tweaksOpen: true });
    const notice = screen.getByRole("button", { name: t.showErrorNotice.replace("{title}", "Detail") });
    expect(notice.getAttribute("data-tooltip")).toBe("ReferenceError: boom");
    notice.click();
    expect(onErrors).toHaveBeenCalled();
    const tweaks = screen.getByRole("button", { name: t.tweaksForArtboard.replace("{title}", "Detail") });
    expect(tweaks.getAttribute("aria-pressed")).toBe("true");
    expect(tweaks.getAttribute("data-tooltip")).toBe(t.hideTweaks);
  });
});
