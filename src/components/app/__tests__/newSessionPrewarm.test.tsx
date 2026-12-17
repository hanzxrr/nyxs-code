// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prewarmNewChat = vi.fn(async (_opts: unknown) => undefined);
let worktreeOn = false;
let environment: string | null = null;

vi.mock("@/lib/claudeCodePrewarm", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  prewarmNewChat: (opts: unknown) => prewarmNewChat(opts as never),
}));
vi.mock("@/lib/sessionWorktree", () => ({ sessionWorktreeOn: () => worktreeOn }));
vi.mock("@/lib/environments", () => ({ pendingEnvironment: () => environment }));
vi.mock("@/components/ui/claude-style-chat-input", () => ({ ClaudeChatInput: () => null }));
vi.mock("@/components/ui/backgrounds-glyph", () => ({ GlyphBackground: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/artifacts/ArtifactStartGreeting", () => ({ ArtifactStartGreeting: () => null }));
vi.mock("@/components/artifacts/ArtifactSurface", () => ({ ArtifactSurface: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const { noteComposerTyping } = await import("@/lib/claudeCodePrewarm");
const { NewSessionScreen } = await import("../NewSessionScreen");

function screen(usesClaudeCode = true) {
  const props = {
    artifactStart: false,
    workspace: "C:/ws",
    lastHere: null,
    resumeSession: async () => undefined,
    tApp: {},
    chatWidth: "",
    chatInputProps: { selectedModel: "claude-code:opus", effort: "high", permissionMode: "plan" },
    tChat: {},
    draftTopBar: <div />,
    usesClaudeCode,
  };
  return render(<NewSessionScreen {...(props as unknown as Parameters<typeof NewSessionScreen>[0])} />);
}

describe("typing in a new session", () => {
  beforeEach(() => {
    prewarmNewChat.mockClear();
    worktreeOn = false;
    environment = null;
  });

  it("starts Claude Code ahead with the composer's model, effort and mode", () => {
    const view = screen();
    noteComposerTyping("new:C:/ws");
    expect(prewarmNewChat).toHaveBeenCalledWith({ modelId: "claude-code:opus", effort: "high", planMode: true, workspace: "C:/ws" });
    view.unmount();
  });

  it("leaves other composers, other models and turns that run elsewhere alone", () => {
    const view = screen();
    noteComposerTyping("new:C:/other");
    noteComposerTyping("some-chat");
    worktreeOn = true;
    noteComposerTyping("new:C:/ws");
    worktreeOn = false;
    environment = "env-1";
    noteComposerTyping("new:C:/ws");
    view.unmount();
    environment = null;
    const other = screen(false);
    noteComposerTyping("new:C:/ws");
    other.unmount();
    expect(prewarmNewChat).not.toHaveBeenCalled();
  });
});
