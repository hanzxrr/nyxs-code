// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewsPanel, type ViewId } from "@/components/ViewsPanel";
import { getTranslations, setLanguage } from "@/lib/i18n";
import { reportCaughtError } from "@/lib/errorReports";
import { setPanelVisual, panelVisualNow } from "@/lib/visualPanel";

const plan = vi.hoisted(() => ({ draw: (): string => "the plan", drawn: 0 }));
const preview = vi.hoisted(() => ({ fails: false }));
vi.mock("@/components/views/PlanView", () => ({
  PlanView: function PlanView() {
    plan.drawn++;
    return <p>{plan.draw()}</p>;
  },
}));
vi.mock("@/components/views/PreviewView", () => ({
  PreviewView: ({ visible }: { visible: boolean }) => {
    if (preview.fails) throw new Error("bad page");
    return <p>{visible ? "the page" : "the hidden page"}</p>;
  },
}));
vi.mock("@/components/views/VisualCanvas", () => ({ VisualCanvas: () => { throw new Error("bad visual"); } }));
vi.mock("@/components/room/RoomView", () => ({ RoomView: () => { throw new Error("bad room"); } }));
vi.mock("@/lib/errorReports", () => ({ reportCaughtError: vi.fn() }));

const t = getTranslations("es-ES");
const onCloseView = vi.fn();
const app = (views: ViewId[], chatId = "a") => (
  <div>
    <p>the chat</p>
    <ViewsPanel open views={views} onCloseView={onCloseView} plan="" workspace="D:/p" previews={[{ slot: "s", workspace: "D:/p", previewFile: "" }]} activePreviewSlot="s" chatId={chatId} />
  </div>
);
const fails = () => { throw new TypeError("no plan"); };
const button = (name: string) => screen.getAllByRole("button", { name });

beforeEach(async () => {
  await setLanguage("es-ES");
  vi.spyOn(console, "error").mockImplementation(() => {});
  plan.draw = () => "the plan";
  plan.drawn = 0;
  preview.fails = false;
});
afterEach(() => {
  cleanup();
  setPanelVisual(null);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("a view of the side panel that fails", () => {
  it("shows it in its own place, and the chat and the other views stay", async () => {
    plan.draw = fails;
    await act(async () => { render(app(["plan", "preview"])); });
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain(t.views.viewFailed);
    expect(notice.textContent).toContain("no plan");
    expect(screen.getByText(t.views.plan)).toBeTruthy();
    expect(screen.getByText("the chat")).toBeTruthy();
    expect(screen.getByText("the page")).toBeTruthy();
    expect(reportCaughtError).toHaveBeenCalledWith(expect.any(TypeError), { view: "plan", componentStack: expect.stringContaining("PlanView") });
  });

  it("is drawn anew once by itself, so a passing failure isn't seen", () => {
    let first = true;
    plan.draw = () => {
      // React itself draws a failed component a second time before giving up on it.
      if (first && plan.drawn <= 2) throw new Error("passing");
      first = false;
      return "the plan";
    };
    render(app(["plan"]));
    expect(screen.getByText("the plan")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reportCaughtError).toHaveBeenCalledOnce();
  });

  it("comes back with Retry, and shows the notice again when it still fails", () => {
    plan.draw = fails;
    render(app(["plan"]));
    fireEvent.click(button(t.views.viewRetry)[0]);
    expect(screen.getByRole("alert")).toBeTruthy();
    plan.draw = () => "the plan";
    fireEvent.click(button(t.views.viewRetry)[0]);
    expect(screen.getByText("the plan")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is tried again in another session", () => {
    plan.draw = fails;
    const { rerender } = render(app(["plan"]));
    plan.draw = () => "the plan";
    rerender(app(["plan"]));
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(app(["plan"], "b"));
    expect(screen.getByText("the plan")).toBeTruthy();
  });

  it("closes from its button and from the header's", () => {
    plan.draw = fails;
    render(app(["plan"]));
    for (const b of button(t.views.close)) fireEvent.click(b);
    expect(onCloseView.mock.calls).toEqual([["plan"], ["plan"]]);
  });

  it("keeps a kept view (the browser) tried again when it's shown again", async () => {
    preview.fails = true;
    let rerender!: (ui: React.ReactNode) => void;
    await act(async () => { ({ rerender } = render(app(["plan", "preview"]))); });
    expect(screen.getByRole("alert").textContent).toContain("bad page");
    expect(screen.getByText("the plan")).toBeTruthy();
    preview.fails = false;
    rerender(app(["plan"]));
    rerender(app(["plan", "preview"]));
    expect(screen.getByText("the page")).toBeTruthy();
  });

  it("names the view, and closes the chat's visual the way it's closed", async () => {
    setPanelVisual({ id: "v", src: "x", title: "Mi visual" });
    await act(async () => { render(app(["room", "visual"])); });
    expect(screen.getByText(t.room.title)).toBeTruthy();
    expect(screen.getByText("Mi visual")).toBeTruthy();
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    const visual = screen.getByText("Mi visual").closest(".absolute")!;
    fireEvent.click(visual.querySelector('[role="alert"] button:last-child')!);
    expect(panelVisualNow()).toBeNull();
    expect(onCloseView).not.toHaveBeenCalled();
  });

  // What took v0.8.102 down: a store whose value is another one at every read.
  it("stops one that renders forever", () => {
    let n = 0;
    function Forever() {
      return useSyncExternalStore(() => () => {}, () => `${n++}`);
    }
    plan.draw = () => "the plan";
    const side = () => <Forever />;
    render(
      <div>
        <p>the chat</p>
        <ViewsPanel open views={["sidechat"]} onCloseView={onCloseView} plan="" workspace="D:/p" previews={[]} chatId="a" sideChat={side} />
      </div>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Maximum update depth exceeded");
    expect(screen.getByText(t.sideChat.title)).toBeTruthy();
    expect(screen.getByText("the chat")).toBeTruthy();
  });
});
