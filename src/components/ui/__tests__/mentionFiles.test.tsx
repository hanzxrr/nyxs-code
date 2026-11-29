// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FileMatch } from "@/lib/fileMention";

const invoke = vi.fn();
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args: unknown) => invoke(cmd, args) }));
const unwatch = vi.fn();
const watch = vi.fn((_dir: string, _cb: () => void) => unwatch);
vi.mock("@/lib/fsWatch", () => ({ subscribeFsChange: (dir: string, cb: () => void) => watch(dir, cb) }));

const { useComposerSuggestions } = await import("@/components/ui/chat-input/useComposerSuggestions");
const { useProjectCommands } = await import("@/lib/useProjectCommands");
const { matchSegments } = await import("@/lib/fileMention");

function suggestions(onSearchFiles: (query: string) => Promise<FileMatch[]>) {
  const textareaRef = { current: document.createElement("textarea") };
  const view = renderHook(() =>
    useComposerSuggestions({ textareaRef, setMessage: () => {}, pendingCursorRef: { current: null }, onSearchFiles, commands: [] }),
  );
  /** The user typed `value`, the caret at its end. */
  const type = (value: string) => {
    textareaRef.current.value = value;
    textareaRef.current.setSelectionRange(value.length, value.length);
    return view.result.current.refreshSuggestions(value, value.length);
  };
  return { ...view, type };
}

const match = (path: string): FileMatch => ({ path, positions: [] });

describe("@ file mentions", () => {
  it("ask the backend for the text after @ on each keystroke", async () => {
    const search = vi.fn(async (q: string) => (q === "nue" ? [match("src/nuevo.ts")] : [match("src/a.ts")]));
    const { result, type } = suggestions(search);
    await act(async () => type("@"));
    expect(result.current.mentionItems.map((m) => m.path)).toEqual(["src/a.ts"]);
    await act(async () => type("@nue"));
    expect(search).toHaveBeenLastCalledWith("nue");
    expect(result.current.mentionItems.map((m) => m.path)).toEqual(["src/nuevo.ts"]);
    await act(async () => type("listo"));
    expect(result.current.mentionOpen).toBe(false);
  });

  it("show only the answer to the latest keystroke", async () => {
    const pending: Record<string, (v: FileMatch[]) => void> = {};
    const { result, type } = suggestions((q) => new Promise((resolve) => { pending[q] = resolve; }));
    act(() => { type("@a"); type("@ab"); });
    await act(async () => { pending["ab"]([match("ab.ts")]); });
    await act(async () => { pending["a"]([match("a.ts")]); });
    expect(result.current.mentionItems.map((m) => m.path)).toEqual(["ab.ts"]);
  });

  it("search the chat's worktree, and the project when the worktree can't be read", async () => {
    invoke.mockImplementation(async (_cmd: string, args: { workspace: string }) => [match(args.workspace === "E:/wt" ? "wt-only.ts" : "project.ts")]);
    const { result } = renderHook(() => useProjectCommands("E:/ws"));
    expect(await result.current.searchProjectFiles("E:/wt", "x")).toEqual([match("wt-only.ts")]);
    expect(invoke).toHaveBeenLastCalledWith("file_index_search", { workspace: "E:/wt", query: "x", limit: 50 });
    invoke.mockImplementation(async (_cmd: string, args: { workspace: string }) => {
      if (args.workspace === "E:/wt") throw new Error("denied");
      return [match("project.ts")];
    });
    expect(await result.current.searchProjectFiles("E:/wt", "x")).toEqual([match("project.ts")]);
  });

  it("keep the worktree being searched watched, and only that one", async () => {
    watch.mockClear();
    unwatch.mockClear();
    invoke.mockImplementation(async () => [match("a.ts")]);
    const { result, unmount } = renderHook(() => useProjectCommands("E:/ws"));
    await result.current.searchProjectFiles("E:/wt", "a");
    await result.current.searchProjectFiles("E:/wt", "ab");
    expect(watch.mock.calls.map((c) => c[0])).toEqual(["E:/wt"]);
    await result.current.searchProjectFiles(null, "a");
    expect(unwatch).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledTimes(1);
    await result.current.searchProjectFiles("E:/wt2", "a");
    unmount();
    expect(watch.mock.calls.map((c) => c[0])).toEqual(["E:/wt", "E:/wt2"]);
    expect(unwatch).toHaveBeenCalledTimes(2);
  });

  it("cut the path into matched and unmatched runs by character", () => {
    expect(matchSegments("añob.ts", [2, 3])).toEqual([
      { text: "añ", hit: false },
      { text: "ob", hit: true },
      { text: ".ts", hit: false },
    ]);
  });
});
