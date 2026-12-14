import { describe, expect, it } from "vitest";
import type { ContextBreakdown, ContextCategory } from "@/lib/claudeCodeUsage";
import { compactWindowOptions, contextRows, contextSections, pickedCompactWindow } from "@/lib/contextPanel";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").chatInput;
const slice = (id: string, tokens: number, kind = "used", extra: Partial<ContextCategory> = {}): ContextCategory => ({ id, name: id, tokens, kind, ...extra });
const breakdown = (categories: ContextCategory[], extra: Partial<ContextBreakdown> = {}): ContextBreakdown => ({ categories, totalTokens: 0, maxTokens: 1_000_000, ...extra });

describe("contextRows", () => {
  it("lists the largest first and keeps four colors when there are more than fit", () => {
    const rows = contextRows(breakdown([
      slice("messages", 9_400), slice("mcp-tools", 23_000), slice("system-tools", 15_700), slice("system-prompt", 11_300),
      slice("skills", 10_000), slice("mcp-instructions", 3_900), slice("autocompact-buffer", 33_000, "buffer"), slice("free", 893_800, "free"),
    ]));
    expect(rows.used.map((r) => [r.category.id, r.color])).toEqual([
      ["mcp-tools", "1"], ["system-tools", "2"], ["system-prompt", "3"], ["skills", "4"], ["messages", "other"], ["mcp-instructions", "other"],
    ]);
    expect(rows.buffer.map((r) => r.color)).toEqual(["muted"]);
  });

  it("gives each its own color when they fit", () => {
    const rows = contextRows(breakdown([slice("a", 5), slice("b", 4), slice("c", 3), slice("d", 2), slice("e", 1), slice("autocompact-buffer", 9, "buffer")]));
    expect(rows.used.map((r) => r.color)).toEqual(["1", "2", "3", "4", "5"]);
  });
});

it("doesn't list a split of Claude Code's own tools that it didn't measure", () => {
  const children = [{ name: "Read", tokens: 5 }];
  const sections = contextSections(breakdown([
    slice("system-tools", 5, "used", { children, childrenEstimated: true }), slice("skills", 5, "used", { children }),
    slice("mcp-tools-deferred", 5, "deferred", { children }), slice("mcp-tools", 5, "used", { children }),
  ]));
  expect(sections.map((c) => c.id)).toEqual(["mcp-tools", "skills", "mcp-tools-deferred"]);
});

describe("pickedCompactWindow", () => {
  const from = (extra: Partial<ContextBreakdown>) => breakdown([], { compactSource: "model-default", compactEnabled: true, ...extra });

  it("shows the user's choice, else what Claude Code's own settings say, else auto", () => {
    expect(pickedCompactWindow(from({ compactSource: "settings" }), 300_000)).toBe(300_000);
    expect(pickedCompactWindow(from({ compactSource: "settings" }), null)).toBe(1_000_000);
    expect(pickedCompactWindow(from({}), null)).toBe("auto");
  });

  it("offers nothing where the choice would do nothing", () => {
    expect(pickedCompactWindow(null, null)).toBeNull();
    expect(pickedCompactWindow(breakdown([], { estimated: true }), 300_000)).toBeNull();
    expect(pickedCompactWindow(from({ compactSource: "env" }), null)).toBeNull();
    expect(pickedCompactWindow(from({ compactEnabled: false }), null)).toBeNull();
    expect(pickedCompactWindow(from({ maxTokens: 200_000 }), 300_000)).toBeNull();
  });
});

describe("compactWindowOptions", () => {
  const windows = [1_000_000, 500_000, 400_000, 300_000];

  it("puts auto first and marks the sizes the chat has outgrown", () => {
    const options = compactWindowOptions({ windows, current: 1_000_000, used: 360_000, t });
    expect(options.map((o) => o.id)).toEqual(["auto", "1000000", "500000", "400000", "300000"]);
    expect(options.filter((o) => o.disabledNote).map((o) => o.id)).toEqual(["400000", "300000"]);
  });

  it("keeps a size of the user's own, and it's never marked", () => {
    const options = compactWindowOptions({ windows, current: 250_000, used: 240_000, t });
    expect(options.at(-1)).toEqual({ id: "250000", label: "250K" });
  });
});
