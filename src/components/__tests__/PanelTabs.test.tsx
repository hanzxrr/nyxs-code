// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewsPanel, type ViewId } from "@/components/ViewsPanel";
import { withoutView, withView, type ChatViews } from "@/lib/useChatViews";
import { getTranslations } from "@/lib/i18n";
import { browserTabsKey, usePublishPanelTabs } from "@/lib/panelTabs";

const files = vi.hoisted(() => ({ mounted: 0 }));
vi.mock("@/components/views/FilesView", async () => {
  const { useEffect } = await import("react");
  return { FilesView: () => { useEffect(() => { files.mounted++; }, []); return <p>the files</p>; } };
});
vi.mock("@/components/views/PlanView", () => ({ PlanView: () => <p>the plan</p> }));
// A browser with two pages that opens a third on "+".
vi.mock("@/components/views/PreviewView", () => ({
  PreviewView: function FakeBrowser({ persistKey, onClose }: { persistKey: string; onClose: () => void }) {
    const [tabs, setTabs] = useState([{ id: "a", label: "Page A" }, { id: "b", label: "Page B" }]);
    const [active, setActive] = useState("a");
    usePublishPanelTabs(browserTabsKey(persistKey), tabs, active, {
      activate: setActive,
      close: (ids, done) => {
        const rest = tabs.filter((tab) => !ids.includes(tab.id));
        setTabs(rest);
        if (!rest.length) onClose();
        done?.();
      },
      add: () => { setTabs([...tabs, { id: "c", label: "Page C" }]); setActive("c"); },
    });
    return <p>page {active}</p>;
  },
}));

const t = getTranslations("en-US");

function Panel({ views, front }: { views: ViewId[]; front?: ViewId }) {
  const [cur, setCur] = useState({ open: true, views, front } as ChatViews);
  const patch = (next: (c: ChatViews) => Partial<ChatViews>) => setCur((c) => ({ ...c, ...next(c) }));
  return (
    <div>
      <div />
      <ViewsPanel
        open={cur.open}
        views={cur.views}
        front={cur.front}
        onOpenView={(v) => patch((c) => withView(c, v))}
        onCloseView={(v) => patch((c) => withoutView(c, v))}
        started
        plan=""
        workspace="/p"
        previews={[{ slot: "s", workspace: "/p", previewFile: "" }]}
        activePreviewSlot="s"
        chatId="chat"
      />
    </div>
  );
}

const tabs = () => screen.queryAllByRole("tab").map((el) => `${el.textContent}${el.getAttribute("aria-selected") === "true" ? "*" : ""}`);
const show = (views: ViewId[], front?: ViewId) => act(async () => { render(<Panel views={views} front={front} />); });
const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(name) });
const close = (name: string) => act(async () => { fireEvent.click(within(tab(name)).getByRole("button")); });

beforeEach(() => {
  sessionStorage.clear();
  files.mounted = 0;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the side panel's tabs", () => {
  it("offers every view when nothing is open, and opens the one picked", async () => {
    await show([]);
    expect(tabs()).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: t.views.files })); });
    expect(tabs()).toEqual([`${t.views.files}*`]);
    expect(screen.getByText("the files")).toBeTruthy();
  });

  it("draws each page of the browser beside the other views, one on screen at a time", async () => {
    await show(["preview", "files"], "files");
    expect(tabs()).toEqual(["Page A", "Page B", `${t.views.files}*`]);
    await act(async () => { fireEvent.click(tab("Page B")); });
    expect(tabs()).toEqual(["Page A", "Page B*", t.views.files]);
    expect(screen.getByText("page b")).toBeTruthy();
    // Files stays mounted behind it: an unsaved file isn't lost.
    await act(async () => { fireEvent.click(tab(t.views.files)); });
    expect(files.mounted).toBe(1);
  });

  it("opens another page from the + menu, last in the bar", async () => {
    await show(["preview", "files"], "files");
    fireEvent.click(screen.getByRole("button", { name: t.views.newTab }));
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: t.titleBar.browser })); });
    expect(tabs()).toEqual(["Page A", "Page B", t.views.files, "Page C*"]);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("goes to the tab on its left when the one in front closes", async () => {
    await show(["files", "preview", "plan"], "plan");
    expect(tabs()).toEqual([t.views.files, "Page A", "Page B", `${t.views.plan}*`]);
    await close(t.views.plan);
    expect(tabs()).toEqual([t.views.files, "Page A", "Page B*"]);
    await act(async () => { fireEvent.click(tab("Page A")); });
    await close("Page A");
    expect(tabs()).toEqual([`${t.views.files}*`, "Page B"]);
  });

  it("closes the others from a tab's menu", async () => {
    await show(["files", "preview", "plan"], "plan");
    fireEvent.contextMenu(tab("Page B"));
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: t.views.closeOtherTabs })); });
    expect(tabs()).toEqual(["Page B*"]);
  });
});
