import type { ViewId } from "@/components/ViewsPanel";
import { toggleSideChat } from "@/lib/sideChat";
import { toggledView, withView } from "@/lib/useChatViews";
import type { AppScope } from "./appScope";

type ToggleEnv = Pick<AppScope, "section" | "navigate" | "navSnapshot" | "patchViews">;

/** The panel belongs to the session (see panelShown): from a full page (Plugins, Routines…) its
 *  buttons and shortcuts go back to the session, where it shows, instead of changing it unseen. */
function backToSession({ section, navigate, navSnapshot }: ToggleEnv): boolean {
  if (section === "code") return false;
  navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
  return true;
}

/** The View menu and the views' shortcuts. */
// The side chat has a conversation to forget on close and a minimized card besides the view.
export function toggleSessionView(v: ViewId, env: ToggleEnv & Pick<AppScope, "openViews">) {
  const back = backToSession(env);
  if (back && env.openViews.includes(v)) return;
  if (v === "sidechat") toggleSideChat();
  else env.patchViews((cur) => (back ? withView(cur, v) : toggledView(cur, v)));
}

/** Shows or hides the panel. Hidden, everything open in it stays as it was. */
export function togglePanel(env: ToggleEnv) {
  const back = backToSession(env);
  env.patchViews((cur) => ({ open: back || !cur.open }));
}
