import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Lock, Mic, MicOff, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cancelDemoAsk, saveDemoMic, savedDemoMic, startDemo, type DemoMic, type DemoState } from "@/lib/demo/demoRecording";
import { useTranslations } from "@/lib/i18n";

type Ask = Extract<DemoState, { phase: "confirm" }>;

/** The microphones the system has; their names show once the app may use the microphone.
 *  Windows' "default" and "communications" entries are aliases of one of them. */
function useMicrophones(active: boolean): MediaDeviceInfo[] {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (!active || !navigator.mediaDevices?.enumerateDevices) return;
    let live = true;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((all) => {
        if (live) setMics(all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications"));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [active]);
  return mics;
}

/**
 * "Record a skill" (the composer's + menu, `/demo`), as Claude's: what gets recorded and a
 * warning about what not to show, before anything is recorded. Recording starts with "Start
 * recording", with the microphone on or off and the one picked, both kept for next time.
 */
export function RecordSkillDialog({ state }: { state: Ask }) {
  const t = useTranslations();
  const td = t.demo;
  const [mic, setMic] = useState<DemoMic>(savedDemoMic);
  const [menu, setMenu] = useState(false);
  const mics = useMicrophones(menu);
  const menuRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  const pick = (next: DemoMic) => {
    setMic(next);
    saveDemoMic(next);
  };
  const start = () => {
    saveDemoMic(mic);
    void startDemo(state.workspace, state.chatId, mic);
  };

  return (
    <Dialog open onClose={cancelDemoAsk} className="max-w-md" initialFocus={startRef} describedBy="record-skill-intro">
      <DialogHeader>
        <Video className="w-4 h-4 text-text-200" aria-hidden />
        <DialogTitle>{td.askTitle}</DialogTitle>
      </DialogHeader>
      <div className="px-4 pb-2 space-y-3">
        <p id="record-skill-intro" className="text-[13px] leading-5 text-text-200">{td.askIntro}</p>
        <p className="flex items-start gap-2 rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] leading-[18px] text-amber-900 dark:text-amber-200">
          <Lock className="w-3.5 h-3.5 mt-[2px] shrink-0" aria-hidden />
          {td.askWarning}
        </p>
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={cancelDemoAsk}>
          {td.askCancel}
        </Button>
        <Button ref={startRef} variant="primary" onClick={start}>
          {td.askStart}
        </Button>
        <div
          ref={menuRef}
          className="relative inline-flex items-center h-7 rounded-[6px] border border-bg-300"
          onKeyDown={(e) => {
            if (e.key === "Escape" && menu) {
              e.stopPropagation();
              setMenu(false);
            }
          }}
        >
          <button
            type="button"
            role="switch"
            aria-checked={mic.on}
            aria-label={mic.on ? td.micOn : td.micOff}
            onClick={() => pick({ ...mic, on: !mic.on })}
            className="h-full px-2 rounded-l-[5px] text-text-300 hover:text-text-100 hover:bg-bg-200 transition-colors"
          >
            {mic.on ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          <span className="w-px h-4 bg-bg-300" aria-hidden />
          <button
            type="button"
            aria-label={td.chooseMic}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
            className="h-full px-1 rounded-r-[5px] text-text-400 hover:text-text-100 hover:bg-bg-200 transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {menu && (
            <div data-mod-menu role="menu" aria-label={td.chooseMic} className="absolute right-0 bottom-full mb-1.5 w-80 bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl p-1 z-10">
              {[{ deviceId: undefined as string | undefined, label: td.systemMic }, ...mics.map((d, i) => ({ deviceId: d.deviceId, label: d.label || `${td.chooseMic} ${i + 1}` }))].map((d) => {
                const chosen = (mic.deviceId ?? undefined) === d.deviceId;
                return (
                  <button
                    key={d.deviceId ?? "default"}
                    type="button"
                    role="menuitemradio"
                    aria-checked={chosen}
                    onClick={() => {
                      pick({ on: true, ...(d.deviceId ? { deviceId: d.deviceId } : {}) });
                      setMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1 rounded-[5px] text-left whitespace-nowrap text-[13px] leading-5 text-text-100 hover:bg-bg-200"
                  >
                    <span className="flex-1 min-w-0 truncate">{d.label}</span>
                    {chosen && <Check className="w-3.5 h-3.5 shrink-0 text-accent" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </DialogFooter>
    </Dialog>
  );
}
