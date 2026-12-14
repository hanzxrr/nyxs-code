// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ContextBreakdown } from "@/lib/claudeCode";

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, update: vi.fn(async () => {}) }));
vi.mock("@/lib/useSettings", () => ({ useSettings: () => store }));

const { ContextMeter } = await import("../ContextMeter");
const { getLanguage, getTranslations } = await import("@/lib/i18n");
const t = getTranslations(getLanguage()).chatInput;

const details: ContextBreakdown = {
  totalTokens: 73_100,
  maxTokens: 1_000_000,
  compactSource: "settings",
  compactEnabled: true,
  categories: [
    { id: "mcp-tools", name: "MCP tools", tokens: 23_000, kind: "used", children: [{ name: "github · search", tokens: 23_000 }] },
    { id: "skills", name: "Skills", tokens: 10_000, kind: "used", children: [{ name: "dataviz", tokens: 6_000 }, { name: "run", tokens: 4_000 }] },
    { id: "autocompact-buffer", name: "Autocompact buffer", tokens: 33_000, kind: "buffer" },
    { id: "mcp-tools-deferred", name: "MCP tools (deferred)", tokens: 94_400, kind: "deferred" },
  ],
};

const open = async (value: ContextBreakdown = details) => {
  const view = render(<ContextMeter used={73_100} total={1_000_000} loadDetails={async () => value} />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: t.contextWindow })); });
  return view;
};

beforeEach(() => { store.settings = {}; store.update.mockClear(); });
afterEach(cleanup);

it("fills the bar with the share of the window in use", () => {
  const { container } = render(<ContextMeter used={250_000} total={1_000_000} />);
  expect(container.querySelector<HTMLElement>("[data-context-fill]")?.style.width).toBe("25%");
});

it("picks the size to compact at without closing the panel", async () => {
  await open();
  const picker = screen.getByRole("button", { name: t.ctxCompactAt });
  fireEvent.mouseDown(picker);
  fireEvent.click(picker);
  const options = screen.getAllByRole("menuitemradio");
  expect(options.map((o) => o.getAttribute("aria-checked"))).toEqual(["false", "true", "false", "false", "false"]);
  fireEvent.mouseDown(options[4]);
  fireEvent.click(options[4]);
  expect(store.update).toHaveBeenCalledWith({ claudeCodeCompactWindow: 300_000 }, "user");
  expect(screen.getByRole("dialog", { name: t.ctxTitle })).toBeTruthy();
});

it("opens a slice's list from its name", async () => {
  await open();
  expect(screen.queryByText("dataviz")).toBeNull();
  const [name] = screen.getAllByRole("button", { name: t.ctxSkills });
  fireEvent.click(name);
  expect(screen.getByText("dataviz")).toBeTruthy();
});

it("has no size to pick for a provider that doesn't compact with Claude Code", async () => {
  await open({ ...details, compactSource: undefined, estimated: true });
  expect(screen.queryByRole("button", { name: t.ctxCompactAt })).toBeNull();
  expect(screen.getByText(t.ctxNoteEstimated)).toBeTruthy();
});
