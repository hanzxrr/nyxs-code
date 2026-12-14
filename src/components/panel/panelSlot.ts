import { createContext } from "react";

/** Where the view in front puts its own buttons, at the right of the side panel's tab bar.
 *  `null` until the bar is on screen; `undefined` outside the panel. */
export const PanelActionsSlot = createContext<HTMLElement | null | undefined>(undefined);

/** A button of the tab bar: the panel's own and the views'. */
export const PANEL_BUTTON = "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 transition-colors hover:bg-bg-300/60 hover:text-text-100";
