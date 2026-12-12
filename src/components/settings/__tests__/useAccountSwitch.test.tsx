// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountSwitch } from "@/components/settings/useAccountSwitch";
import type { Chat } from "@/lib/chatStore";
import { heavySessions, setHeavySessionsHost } from "@/lib/heavySessions";
import { getLanguage, getTranslations } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import { CLAUDE_CODE_MODELS } from "@/lib/claudeCodeModels";

const t = getTranslations(getLanguage()).modals;
const now = Date.now();
const chat = (id: string, over: Partial<Chat> = {}): Chat => ({
  id,
  title: `Session ${id}`,
  model: CLAUDE_CODE_MODELS[0].id,
  contextTokens: 400_000,
  messages: [{ id: "m", role: "assistant", content: "x", createdAt: now }],
  ...over,
});

let chats: Chat[];
let busy: Set<string>;
let compacted: string[];
/** Ends the compaction under way. */
let finish: () => void;
let aborted: string[];

beforeEach(() => {
  chats = [chat("a"), chat("b")];
  busy = new Set();
  compacted = [];
  aborted = [];
  setHeavySessionsHost({
    settings: { "claude-code": { models: CLAUDE_CODE_MODELS } } as unknown as Settings,
    chats: () => chats,
    busy: (id) => busy.has(id),
    savedAt: () => undefined,
    compact: (id) => {
      compacted.push(id);
      return new Promise((r) => (finish = r));
    },
    abortCompact: (id) => {
      aborted.push(id);
      finish();
    },
  });
});
afterEach(() => {
  cleanup();
  setHeavySessionsHost(null);
});

const go = vi.fn();
function Panel({ canCompact = true }: { canCompact?: boolean }) {
  const [ask, element] = useAccountSwitch();
  return (
    <>
      <button onClick={() => ask(go, canCompact)}>use</button>
      {element}
    </>
  );
}
async function start(canCompact = true) {
  go.mockClear();
  render(<Panel canCompact={canCompact} />);
  await press("use");
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("the sessions another account would read whole", () => {
  it("are Claude Code's, large, recently used and not working", () => {
    const old = now - 2 * 60 * 60 * 1000;
    chats = [
      chat("a"),
      chat("small", { contextTokens: 90_000 }),
      chat("other", { model: "openai:gpt-5" }),
      chat("old", { messages: [{ id: "m", role: "assistant", content: "x", createdAt: old }] }),
      chat("working"),
    ];
    busy.add("working");
    expect(heavySessions(now).map((s) => s.id)).toEqual(["a"]);
  });
});

describe("switching the Claude account", () => {
  it("doesn't ask when no session would be costly", async () => {
    chats = [];
    await start();
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("compacts each session and then switches", async () => {
    await start();
    expect(screen.getByText(t.accountContext.replace("{count}", "2"))).toBeTruthy();
    await press(t.accountCompactSwitch);
    expect(screen.getByText(t.accountCompacting.replace("{n}", "1").replace("{total}", "2").replace("{title}", "Session a"))).toBeTruthy();
    await act(async () => finish());
    expect(compacted).toEqual(["a", "b"]);
    expect(go).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("switches without compacting, and Escape keeps the account", async () => {
    await start();
    await act(async () => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(go).not.toHaveBeenCalled();
    await press("use");
    await press(t.accountSwitchOnly);
    expect(compacted).toEqual([]);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("stops while it compacts, switching or not", async () => {
    await start();
    await press(t.accountCompactSwitch);
    await press(t.cancel);
    expect(aborted).toEqual(["a"]);
    expect(go).not.toHaveBeenCalled();
    await press("use");
    await press(t.accountCompactSwitch);
    await press(t.accountSwitchNow);
    expect(aborted).toEqual(["a", "a"]);
    expect(compacted).toEqual(["a", "a"]);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("only warns when the account in use has no limit left to compact with", async () => {
    chats = [chat("a")];
    await start(false);
    expect(screen.getByText(t.accountSwitchTitle)).toBeTruthy();
    expect(screen.getByText(t.accountContextOne)).toBeTruthy();
    await press(t.accountSwitch);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
