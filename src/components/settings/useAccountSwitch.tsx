import { useEffect, useRef, useState, type ReactNode } from "react";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { compactSessions, heavySessions, type HeavySession } from "@/lib/heavySessions";
import { useTranslations } from "@/lib/i18n";

interface Asking {
  sessions: HeavySession[];
  /** The account in use can still compact them (its limit isn't used up). */
  canCompact: boolean;
  /** The session being compacted; null while it asks. */
  at: number | null;
  go: () => void;
}

/**
 * Switches the Claude account with `go`, first asking to compact the sessions whose whole context
 * the new account would read again on their next message. With none, it switches at once. Render
 * the element anywhere.
 */
export function useAccountSwitch(): [(go: () => void, canCompact: boolean) => void, ReactNode] {
  const t = useTranslations().modals;
  const [asking, setAsking] = useState<Asking | null>(null);
  const run = useRef<AbortController | null>(null);
  // Leaving Settings while it compacts stops it, and the account stays.
  useEffect(() => () => run.current?.abort(), []);

  const request = (go: () => void, canCompact: boolean) => {
    const sessions = heavySessions();
    if (sessions.length) setAsking({ sessions, canCompact, at: null, go });
    else go();
  };
  const close = () => {
    run.current?.abort();
    run.current = null;
    setAsking(null);
  };
  if (!asking) return [request, null];

  const { sessions, canCompact, at, go } = asking;
  const switchNow = () => {
    close();
    go();
  };
  const compact = () => {
    const controller = new AbortController();
    run.current = controller;
    setAsking({ ...asking, at: 0 });
    void compactSessions(sessions, (i) => setAsking((a) => a && { ...a, at: i }), controller.signal)
      .catch((e: unknown) => console.warn("compacting before an account switch failed", e))
      .then(() => {
        if (!controller.signal.aborted) switchNow();
      });
  };

  if (at !== null) {
    const body = t.accountCompacting
      .replace("{n}", String(at + 1))
      .replace("{total}", String(sessions.length))
      .replace("{title}", () => sessions[at].title);
    return [request, <PromptDialog key="compacting" title={t.accountCompactingTitle} body={body} cancelLabel={t.cancel} confirmLabel={t.accountSwitchNow} onCancel={close} onConfirm={switchNow} />];
  }
  const body = sessions.length === 1 ? t.accountContextOne : t.accountContext.replace("{count}", String(sessions.length));
  return [
    request,
    canCompact ? (
      <PromptDialog key="ask" title={t.accountCompactTitle} body={body} cancelLabel={t.accountSwitchOnly} confirmLabel={t.accountCompactSwitch} onCancel={switchNow} onDismiss={close} onConfirm={compact} />
    ) : (
      <PromptDialog key="ask" title={t.accountSwitchTitle} body={body} cancelLabel={t.cancel} confirmLabel={t.accountSwitch} onCancel={close} onConfirm={switchNow} />
    ),
  ];
}
