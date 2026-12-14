import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PanelActionsSlot } from "./panelSlot";

/** A view's buttons, shown in the panel's tab bar while it is the one in front (`show`). Outside
 *  the panel they stay where they are written. */
export function PanelActions({ show = true, children }: { show?: boolean; children: ReactNode }) {
  const slot = useContext(PanelActionsSlot);
  if (slot === undefined) return <>{children}</>;
  return slot && show ? createPortal(children, slot) : null;
}
