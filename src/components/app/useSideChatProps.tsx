import { useCallback, useMemo } from "react";
import type { ChatMessage } from "@/components/Message";
import { SideChatPane, type SideChatInputBase } from "@/components/SideChat";
import { sideKey } from "@/lib/sideChat";
import type { AppScope } from "@/lib/app/appScope";

const NO_SIDE_MESSAGES: ChatMessage[] = [];

/** What the side chat reads of the open session. */
export function useSideChatProps({ modelOptions, h, workspace, sideDocked, sideFloating, activeChat, activeId, effectiveModel, settings }: Pick<AppScope, "modelOptions" | "h" | "workspace" | "sideDocked" | "sideFloating" | "activeChat" | "activeId" | "effectiveModel" | "settings">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // After the handlers above: the compiler takes a hook given closures over the chats as one
  // that may change them, and these memos read a chat's messages.
  const sideChatInput: SideChatInputBase = useMemo(
    () => ({ models: modelOptions, onOpenSettings: h.openSettings, onManageModels: h.manageModels, workspace }),
    [h, modelOptions, workspace],
  );
  // The side chat reads the conversation only when it sends: closed, it doesn't get every tick's.
  const sideMessages = (sideDocked || sideFloating) && activeChat ? activeChat.messages : NO_SIDE_MESSAGES;
  // Only keeps the side chat from re-rendering on every tick.
  const sideChatProps = useMemo(
    () => ({ chatId: activeId, messages: sideMessages, modelId: effectiveModel, settings, input: sideChatInput }),
    [activeId, sideMessages, effectiveModel, settings, sideChatInput],
  );
  const sideChatView = useCallback(
    (pane: { onToggleMaximize: () => void; maximized: boolean }) => <SideChatPane key={sideKey(activeId)} {...sideChatProps} {...pane} />,
    [activeId, sideChatProps],
  );
  return { sideChatProps, sideChatView };
}
