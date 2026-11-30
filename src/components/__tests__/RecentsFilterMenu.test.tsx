// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecentsFilterMenu } from "@/components/RecentsFilterMenu";
import { DEFAULT_RECENTS_FILTER } from "@/lib/recentsFilter";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").recentsFilter;
afterEach(cleanup);

function setup(value = DEFAULT_RECENTS_FILTER) {
  const handlers = { onChange: vi.fn(), onNewSection: vi.fn(), onViewAll: vi.fn() };
  render(<RecentsFilterMenu value={value} projects={["C:/work/optimicer", "C:/work/web"]} {...handlers} />);
  fireEvent.click(screen.getByRole("button", { name: t.organize }));
  return handlers;
}

describe("the Organize menu", () => {
  it("is laid out as Claude's: group, sort, show, a new section, reset and view all", () => {
    setup();
    const items = screen.getAllByRole("menuitem").map((b) => b.textContent);
    expect(items[0]).toContain(t.groupBy);
    expect(items[1]).toContain(t.sortBy);
    expect(items[2]).toContain(t.show);
    expect(items.slice(3)).toEqual([t.newSection, t.reset, t.viewAll]);
    expect(screen.getByRole("menuitem", { name: t.reset })).toHaveProperty("disabled", true);
  });

  it("opens every session, starts a section and filters by project from Show", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("menuitem", { name: t.viewAll }));
    expect(h.onViewAll).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.organize }));
    fireEvent.click(screen.getByRole("menuitem", { name: t.newSection }));
    expect(h.onNewSection).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.organize }));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(t.show) }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "web" }));
    expect(h.onChange).toHaveBeenCalledWith({ ...DEFAULT_RECENTS_FILTER, project: "C:/work/web" });
  });

  it("resets a changed filter to the defaults", () => {
    const h = setup({ ...DEFAULT_RECENTS_FILTER, groupBy: "date" });
    fireEvent.click(screen.getByRole("menuitem", { name: t.reset }));
    expect(h.onChange).toHaveBeenCalledWith(DEFAULT_RECENTS_FILTER);
  });
});
