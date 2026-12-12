import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogTitle } from "@/components/ui/dialog";

const BUTTON = "rounded-[8px] px-[9px] text-[14px] font-[450]";

/** A short question: a title, one paragraph and two buttons, with no icon and no close button
 *  (Escape, a click outside and the first button all cancel). The questions a project asks when
 *  it opens use it, so they read as one family. */
export function PromptDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  onCancel,
  onDismiss = onCancel,
  onConfirm,
  role,
}: {
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  /** Escape or a click outside, when the first button does something other than cancel. */
  onDismiss?: () => void;
  onConfirm: () => void;
  role?: "dialog" | "alertdialog";
}) {
  const bodyId = useId();
  return (
    <Dialog
      open
      onClose={onDismiss}
      role={role}
      describedBy={bodyId}
      dim
      className="max-w-[400px] border-text-100/[0.08] px-4 pt-3 pb-4 shadow-[0_4px_8px_rgba(0,0,0,0.08),0_12px_28px_-2px_rgba(0,0,0,0.24)]"
    >
      <DialogTitle className="text-[15px] leading-5 font-[520]">{title}</DialogTitle>
      <p id={bodyId} className="mt-1 min-h-0 overflow-y-auto text-[14px] leading-5 text-text-300 [overflow-wrap:anywhere]">
        {body}
      </p>
      <DialogFooter className="flex-wrap px-0 pt-4 pb-0">
        <Button variant="ghost" className={`${BUTTON} bg-text-100/15 text-text-100 hover:bg-text-100/20`} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant="primary" className={`${BUTTON} bg-text-100 text-bg-0 hover:bg-text-100 hover:brightness-110`} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
