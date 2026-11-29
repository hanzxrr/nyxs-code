/** The panes the agent can bring up in the right panel (ShowPane): each one an existing view. */
export const SHOWABLE_PANES = ["diff", "terminal", "preview", "files"] as const;
export type ShowablePane = (typeof SHOWABLE_PANES)[number];

/** Asks the chat's right panel to show a pane; useChatViews listens for it on `window`. */
export const SHOW_PANE_EVENT = "nyxs:show-pane";

export interface ShowPaneRequest {
  /** The chat whose panel shows it; the one on screen when unset. */
  chat?: string;
  pane: ShowablePane;
  /** An absolute path: the file whose changes `diff` shows, or the one `files` opens. */
  path?: string;
}

export function requestShowPane(detail: ShowPaneRequest): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<ShowPaneRequest>(SHOW_PANE_EVENT, { detail }));
}
