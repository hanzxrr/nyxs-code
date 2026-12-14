import type { ComponentType } from "react";
import type { ViewId } from "@/components/ViewsPanel";
import type { Translations } from "@/lib/i18n";
import type { ShortcutId } from "@/lib/keyBindings";
import {
  AgentsGlyph, BackgroundGlyph, BrowserGlyph, ChangesGlyph, FilesGlyph, PlanGlyph, RoomGlyph, SideChatGlyph, TerminalGlyph, VideoGlyph,
  VisualGlyph,
} from "./icons";

export const VIEW_ICONS: Record<ViewId, ComponentType<{ className?: string }>> = {
  diff: ChangesGlyph,
  preview: BrowserGlyph,
  files: FilesGlyph,
  terminal: TerminalGlyph,
  sidechat: SideChatGlyph,
  room: RoomGlyph,
  background: BackgroundGlyph,
  plan: PlanGlyph,
  fleet: AgentsGlyph,
  video: VideoGlyph,
  visual: VisualGlyph,
};

/** A view's name. A visual has its own title, which the panel puts on its tab. */
export function viewLabel(t: Translations, id: ViewId): string {
  switch (id) {
    case "preview": return t.titleBar.browser;
    case "background": return t.views.backgroundTasks;
    case "fleet": return t.views.agentsView;
    case "video": return t.videoPanel.title;
    case "sidechat": return t.sideChat.title;
    case "room": return t.room.title;
    case "visual": return "";
    default: return t.views[id];
  }
}

export interface ViewItem {
  id: ViewId;
  shortcut?: ShortcutId;
}

/** The views the user opens from the panel, in groups. `started`: the chat has messages; its
 *  changes, background tasks, plan and side chat are about them. */
export function viewGroups(started: boolean): ViewItem[][] {
  return [
    [
      ...(started ? [{ id: "diff", shortcut: "toggleDiff" } as const] : []),
      { id: "preview", shortcut: "togglePreview" },
      { id: "files", shortcut: "toggleFiles" },
      { id: "terminal", shortcut: "toggleTerminal" },
    ],
    [
      ...(started ? [{ id: "sidechat", shortcut: "sideChat" } as const] : []),
      { id: "room" },
    ],
    [
      ...(started ? [{ id: "background" } as const, { id: "plan" } as const] : []),
      { id: "fleet" },
      { id: "video" },
    ],
  ];
}
