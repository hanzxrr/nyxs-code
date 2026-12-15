import { useMemo } from "react";
import { GitBar } from "@/components/GitBar";
import { PlanLimitBar } from "@/components/PlanLimitBar";
import { SessionRecap } from "@/components/SessionRecap";
import { getModel } from "@/lib/models";
import type { Chat } from "@/lib/chatStore";
import { GoalCard } from "@/components/goal/GoalCard";
import { WrapUpTray } from "@/components/WrapUpTray";
import { lastWrapUpOf, type WrapUp } from "@/lib/turnWrapUp";
import { proposalsOf } from "@/lib/proposeTask";
import { ModBand } from "@/components/mods/ModBand";
import type { AppScope } from "@/lib/app/appScope";

/** What the bar over a pane's composer shows, as data (the memo of `paneTopBars` keys on it). */
interface PaneTopBar {
  id: string;
  working: boolean;
  claudeCode: boolean;
  goal: Chat["goal"] | null;
  /** The session's output tokens, for the goal card's own (GoalCard). */
  output: number | null;
  started: boolean;
  gitDir: string | null;
  sessionWorkspace: string | null;
  /** The chat's last message, which its recap belongs to (SessionRecap). */
  lastId: string | null;
  /** The wrap-up its last reply ended with, and the tasks it proposed (WrapUpTray). */
  wrapUp: WrapUp | null;
  proposals: { title: string; message: string }[];
  /** The next-prompt suggestion for its last reply (the active session's only), which the card
   *  offers as a reply when the wrap-up offers none. */
  suggestion: string | null;
}

/** The bars over each pane's composer. */
export function usePaneTopBars({ activeId, usesClaudeCode, effectiveModel, settings, paneChats, streamingIds, workspace, h, shownSuggestion }: Pick<AppScope, "activeId" | "usesClaudeCode" | "effectiveModel" | "settings" | "paneChats" | "streamingIds" | "workspace" | "h" | "shownSuggestion">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const usesClaudeCodeIn = (chat: Chat) => (chat.id === activeId ? usesClaudeCode : getModel(chat.model ?? effectiveModel, settings)?.provider === "claude-code");
  // The bars over each pane's composer, built again only when what they show changes.
  const topBarKey = `${JSON.stringify(paneChats.map((c): PaneTopBar => ({
    id: c.id,
    working: streamingIds.has(c.id),
    claudeCode: usesClaudeCodeIn(c),
    goal: c.goal ?? null,
    output: c.goal ? (c.usageTotals?.output ?? null) : null,
    started: c.messages.length > 0,
    gitDir: c.worktree?.path ?? workspace,
    sessionWorkspace: c.workspace ?? workspace,
    lastId: c.messages[c.messages.length - 1]?.id ?? null,
    wrapUp: lastWrapUpOf(c.messages[c.messages.length - 1]) ?? null,
    proposals: proposalsOf(c.messages[c.messages.length - 1]),
    suggestion: c.id === activeId ? (shownSuggestion ?? null) : null,
  })))}`;
  const paneTopBars = useMemo(() => {
    const bars = JSON.parse(topBarKey) as PaneTopBar[];
    return new Map(bars.map((b) => [b.id, (
      <>
        <ModBand sessionKey={b.id} isWorking={b.working} />
        {b.claudeCode && <PlanLimitBar chatId={b.id} />}
        <SessionRecap chatId={b.id} lastId={b.lastId} streaming={b.working} wrappedUp={!!b.wrapUp} read={h.recapInput} />
        {(b.wrapUp || b.proposals.length > 0) && b.lastId && !b.working && <WrapUpTray key={b.lastId} chatId={b.id} replyId={b.lastId} wrapUp={b.wrapUp} proposals={b.proposals} suggestion={b.suggestion ?? undefined} />}
        {b.goal && (
          <GoalCard
            chatId={b.id}
            goal={b.goal}
            working={b.working}
            sessionOutput={b.output ?? undefined}
            onEdit={() => h.editGoal(b.goal?.text ?? "")}
            onClear={() => h.clearGoal(b.id)}
          />
        )}
        {b.started && (
          <GitBar
            key={`${b.gitDir ?? ""}\n${b.id}`}
            workspace={b.gitDir}
            sessionId={b.id}
            sessionWorkspace={b.sessionWorkspace}
            disabled={b.working}
            onOpenChanges={() => h.openReview()}
            onCreatePr={h.createPr}
          />
        )}
      </>
    )]));
  }, [h, topBarKey]);
  return paneTopBars;
}
