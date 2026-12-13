import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { TopCard } from "@/components/ui/top-card";
import { useTranslations } from "@/lib/i18n";
import { finishBeforeClose } from "@/lib/beforeClose";
import { answerGuard, endWaiting, guardWork, isBusy, useWorkGuard } from "@/lib/workGuard";
import { isQuitting, trayEnabled } from "@/lib/desktopSettings";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Closing the window, or an update's restart, with turns in progress: asks whether to go ahead,
 *  wait for them to end or cancel, and while it waits says so in a card under the title bar.
 *  How many sessions are working comes from useStreamingChats. */
export function WorkGuard() {
  const t = useTranslations();
  const tw = t.workGuard;
  const g = useWorkGuard();

  // Every way to close the window (its X, Alt+F4, the taskbar) asks for it first. With the tray
  // icon on, closing only hides the window and Nyxs keeps running there; quitting on purpose
  // (the menu's or the tray's Quit) closes it for real.
  useEffect(() => {
    if (!isTauri) return;
    let alive = true;
    let off: (() => void) | undefined;
    let allowed = false;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      const unlisten = await win.onCloseRequested(async (e) => {
        // Never throws: a failing handler would leave the window impossible to close.
        try {
          if (!allowed && !isQuitting() && trayEnabled()) {
            e.preventDefault();
            void win.hide();
            return;
          }
          if (allowed || !isBusy()) {
            // The window goes once this answers: what was waiting to be saved is saved first.
            await finishBeforeClose();
            return;
          }
          e.preventDefault();
          guardWork("quit", () => {
            allowed = true;
            void win.close();
          });
        } catch (err) {
          console.warn("asking before closing failed", err);
        }
      });
      if (alive) off = unlisten;
      else unlisten();
    })().catch(() => undefined);
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const count = String(g.busy);
  return (
    <>
      {g.asking && (
        <ConfirmDialog
          title={tw.title}
          message={(g.asking === "quit" ? tw.quitBody : tw.updateBody).replace("{count}", count)}
          cancelLabel={t.modals.cancel}
          alternative={{ label: g.asking === "quit" ? tw.quitAnyway : tw.updateNow, onClick: () => answerGuard("now") }}
          confirmLabel={g.asking === "quit" ? tw.waitAndQuit : tw.updateWhenFree}
          onConfirm={() => answerGuard("wait")}
          onCancel={() => answerGuard("cancel")}
        />
      )}
      {g.waiting && (
        <TopCard role="status">
          <Loader2 className="w-4 h-4 shrink-0 text-accent animate-spin" aria-hidden />
          <span className="text-[12px] text-text-200 leading-snug">
            {(g.waiting === "quit" ? tw.waitingQuit : tw.waitingUpdate).replace("{count}", count)}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button variant="ghost" onClick={() => endWaiting(false)}>
              {t.modals.cancel}
            </Button>
            <Button onClick={() => endWaiting(true)}>{g.waiting === "quit" ? tw.quitNow : tw.updateNow}</Button>
          </div>
        </TopCard>
      )}
    </>
  );
}
