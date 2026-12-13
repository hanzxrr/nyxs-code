import type { ViewId } from "@/components/ViewsPanel";
import { toggleSideChat } from "@/lib/sideChat";
import { toggleViewGuarded } from "@/lib/viewCloseGuard";
import { toggledView, withView } from "@/lib/useChatViews";
import type { AppScope } from "./appScope";

/** The views menu and its shortcuts: closing a view (Files with an unsaved file) asks as its X does. */
// The side chat has a conversation to forget on close and a minimized card besides the view.
export function toggleSessionView(v: ViewId, env: Pick<AppScope, "section" | "navigate" | "navSnapshot" | "openViews" | "patchViews">) {
  const { section, navigate, navSnapshot, openViews, patchViews } = env;
  // The panel belongs to the session (see panelShown): from a full page (Plugins, Routines…)
  // a view's button goes back to the session with that view open, instead of closing it
  // unseen.
  if (section !== "code") {
    navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
    if (openViews.includes(v)) return;
    if (v === "sidechat") toggleSideChat();
    else patchViews((cur) => withView(cur, v));
    return;
  }
  if (v === "sidechat") toggleSideChat();
  else toggleViewGuarded(v, openViews.includes(v), () => patchViews((cur) => toggledView(cur, v)));
}
