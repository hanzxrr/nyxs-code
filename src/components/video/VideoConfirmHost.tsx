import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useTranslations } from "@/lib/i18n";
import { registerVideoConfirmHost, type VideoConfirmRequest } from "@/lib/video/confirm";

interface Pending {
  request: VideoConfirmRequest;
  done: (accepted: boolean) => void;
}

/** The dialog the Video view uses for a deletion the agent asked for: the agent's call waits
 *  here, and nothing is deleted unless the user accepts. It is the picker's own dialog. */
export function VideoConfirmHost() {
  const t = useTranslations().videoPanel;
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);
  useEffect(() => registerVideoConfirmHost((request, done) => setPending({ request, done })), []);
  // Leaving the view is a "no": the agent's call must not wait forever.
  useEffect(() => () => pendingRef.current?.done(false), []);
  if (!pending) return null;
  const project = pending.request.project;
  const finish = (accepted: boolean) => {
    const p = pending;
    setPending(null);
    p?.done(accepted);
  };
  return (
    <ConfirmDialog
      title={t.deleteTitle.replace("{name}", project.name)}
      message={(project.kind === "remotion" ? t.deleteMessageRemotion : t.deleteMessage).replace("{folder}", project.path)}
      confirmLabel={t.deleteProject}
      cancelLabel={t.cancel}
      danger
      focusCancel
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  );
}