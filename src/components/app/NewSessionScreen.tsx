import { useEffect, type ReactNode } from "react";
import { ArtifactStartGreeting } from "@/components/artifacts/ArtifactStartGreeting";
import { ArtifactSurface } from "@/components/artifacts/ArtifactSurface";
import { ClaudeChatInput } from "@/components/ui/claude-style-chat-input";
import { cn } from "@/lib/utils";
import { GlyphBackground } from "@/components/ui/backgrounds-glyph";
import { NEW_VOICE_CHAT } from "@/lib/claudeVoice/call";
import { onComposerTyping, prewarmNewChat } from "@/lib/claudeCodePrewarm";
import { pendingEnvironment } from "@/lib/environments";
import { sessionWorktreeOn } from "@/lib/sessionWorktree";
import type { AppScope } from "@/lib/app/appScope";

/** A new session with no messages yet: drifting glyphs behind the empty screen. */
export function NewSessionScreen({ artifactStart, workspace, lastHere, resumeSession, tApp, chatWidth, chatInputProps, tChat, draftTopBar, usesClaudeCode }: Pick<AppScope, "artifactStart" | "workspace" | "lastHere" | "resumeSession" | "tApp" | "chatWidth" | "chatInputProps" | "tChat" | "draftTopBar" | "usesClaudeCode">) {
  const draftKey = `new:${workspace ?? ""}`;
  const { selectedModel, effort, permissionMode } = chatInputProps;
  // The first character typed starts the Claude Code process the first turn will take, so the
  // CLI's start-up and its MCP servers (two seconds or more) don't wait for Enter. Not with the
  // Worktree switch or a saved environment: that turn runs in another folder or with other
  // variables, so it couldn't take this process.
  useEffect(
    () =>
      onComposerTyping((key) => {
        if (key !== draftKey || !usesClaudeCode || sessionWorktreeOn() || pendingEnvironment()) return;
        void prewarmNewChat({ modelId: selectedModel, effort, planMode: permissionMode === "plan", workspace });
      }),
    [draftKey, usesClaudeCode, selectedModel, effort, permissionMode, workspace],
  );
  return (
    <NewChatGround artifact={artifactStart}>
      <div className="relative flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 pt-6">
        {artifactStart && <ArtifactStartGreeting />}
        {workspace && lastHere && !artifactStart && (
          <div className="max-w-2xl mx-auto px-2 mt-3 flex justify-center">
            <button
              onClick={() => void resumeSession(lastHere.id, lastHere.workspace ?? workspace)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] border border-bg-300 bg-bg-100 text-sm text-text-200 hover:bg-bg-200 transition-colors"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-accent" />
              <span className="truncate max-w-[20rem]">
                {tApp.continueLastSession}
                {lastHere.title ? ` · ${lastHere.title}` : ""}
              </span>
            </button>
          </div>
        )}
      </div>
      <div className="relative px-4 pb-2 pt-2 shrink-0">
        <div className={cn("relative mx-auto", chatWidth)}>
          <ClaudeChatInput
            {...chatInputProps}
            placeholder={tChat.codingRequestPlaceholder}
            lockWorkspace={false}
            mascot="intro"
            topBar={draftTopBar}
            draftKey={draftKey}
            voiceChatId={usesClaudeCode && workspace ? NEW_VOICE_CHAT : undefined}
          />
        </div>
      </div>
    </NewChatGround>
  );
}

/** The new session's ground: drifting glyphs, or for an artifact's new chat the artifact's own
 *  plain surface (ArtifactSurface). */
function NewChatGround({ artifact, children }: { artifact: boolean; children: ReactNode }) {
  const chat = <div data-file-drop-zone className="relative flex-1 flex flex-col min-h-0">{children}</div>;
  if (artifact) return <ArtifactSurface className="flex-1 flex flex-col min-h-0">{chat}</ArtifactSurface>;
  return (
    <GlyphBackground className="flex-1 flex flex-col min-h-0" glowColor="var(--text-400)" shapeColor="var(--accent)">
      {chat}
    </GlyphBackground>
  );
}
