import { useEffect } from "react";
import { closeSideChat, setSideChatAvailable, setSideChatDocked, setSideChatFor, setSideChatHost, sideKey, useSideChat } from "@/lib/sideChat";
import { forgetMinimized } from "@/lib/minimizedViews";
import { withView, withoutView } from "@/lib/useChatViews";
import type { AppScope } from "./appScope";

/** The session's side chat as a view of its panel, or a card. */
export function useSideChatDock({ activeId, patchViews, openViews, currentViews, activeChat }: Pick<AppScope, "activeId" | "patchViews" | "openViews" | "currentViews" | "activeChat">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // Each session's side chat: a view of its own panel, so switching sessions hides it with the
  // rest of the panel; its minimized card shows only for the session on screen.
  useEffect(() => { setSideChatFor(activeId); }, [activeId]);
  useEffect(() => {
    setSideChatHost({
      dock: () => patchViews((cur) => withView(cur, "sidechat")),
      undock: () => patchViews((cur) => withoutView(cur, "sidechat")),
    });
    return () => setSideChatHost(null);
  }, [patchViews]);
  const sideDocked = openViews.includes("sidechat");
  const sideTab = currentViews?.views.includes("sidechat") ?? false;
  // A minimized panel opened again, from its card or its title-bar button: its card goes.
  useEffect(() => {
    if (openViews.includes("preview")) forgetMinimized("preview");
    if (openViews.includes("terminal")) forgetMinimized("terminal");
  }, [openViews]);
  useEffect(() => { setSideChatDocked(sideDocked); }, [sideDocked]);
  const sideFloating = useSideChat().sessions[sideKey(activeId)]?.floating ?? false;
  // Only for a session with messages: there's nothing to ask about before, and a new session
  // only gets its id with its first message.
  const sideAvailable = (activeChat?.messages.length ?? 0) > 0;
  useEffect(() => {
    setSideChatAvailable(sideAvailable);
    // Emptied by /clear while open.
    if (!sideAvailable && (sideTab || sideFloating)) closeSideChat();
  }, [sideAvailable, sideTab, sideFloating]);
  return { sideDocked, sideFloating };
}
