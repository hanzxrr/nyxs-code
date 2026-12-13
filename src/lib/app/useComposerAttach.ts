import { useEffect } from "react";
import type { PickedElement } from "@/lib/pickedElement";
import { replyAttachTarget } from "@/lib/replyAttachTarget";
import { setComposerAttach } from "@/lib/composerAttach";
import { useStableHandlers } from "@/lib/stableProps";
import type { AppScope } from "./appScope";

/** Pictures and page elements added to the message being written. */
export function useComposerAttach({ attachElementRef, attachFilesRef }: Pick<AppScope, "attachElementRef" | "attachFilesRef">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const pickElementContext = (element: PickedElement) => {
    const reply = replyAttachTarget();
    if (reply) reply.element(element);
    else attachElementRef.current?.(element);
  };

  const attachPreviewImage = (file: File) => {
    const reply = replyAttachTarget();
    if (reply) reply.files([file]);
    else attachFilesRef.current?.([file]);
  };
  // The image viewer's "Add to message" (an annotated picture) lands where a page's screenshot does.
  const latestAttach = useStableHandlers({ attachPreviewImage });
  useEffect(() => {
    setComposerAttach((files) => files.forEach((f) => latestAttach.attachPreviewImage(f)));
    return () => setComposerAttach(null);
  }, [latestAttach]);
  return { pickElementContext, attachPreviewImage };
}
