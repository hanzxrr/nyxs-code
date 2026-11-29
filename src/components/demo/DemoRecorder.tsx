import { useEffect, useState } from "react";
import { AlertCircle, Loader2, Mic, MicOff, Video, X } from "lucide-react";
import type { SendPayload } from "@/components/ui/claude-style-chat-input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { demoFrame } from "@/lib/demo/demoApi";
import { clock } from "@/lib/demo/demoPrompt";
import {
  discardDemo,
  dismissDemoError,
  proposeSkill,
  setNarration,
  stopDemo,
  toggleFrame,
  useDemoState,
  type DemoState,
  type NarrationStatus,
} from "@/lib/demo/demoRecording";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Review = Extract<DemoState, { phase: "review" }>;

const BAR =
  "fixed top-11 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 max-w-[calc(100vw-2rem)] rounded-[8px] border border-bg-300 bg-bg-200 shadow-lg pl-3 pr-2 py-2 animate-fade-in";

/** The time since the recording started, ticking each second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="font-mono text-[12px] tabular-nums text-text-300">{clock(now - since)}</span>;
}

/** Recording a demonstration (`/demo`): a card under the title bar while it records, then a
 *  dialog to review what the agent will get (frames, windows, narration) before it is asked for
 *  a draft skill. */
export function DemoRecorder({
  model,
  onSend,
}: {
  model: string;
  onSend: (payload: SendPayload, displayText: string, chatId: string | null) => void;
}) {
  const t = useTranslations();
  const td = t.demo;
  const s = useDemoState();

  if (s.phase === "idle") return null;
  if (s.phase === "review") return <DemoReview state={s} model={model} onSend={onSend} />;
  if (s.phase === "error") {
    return (
      <div role="alert" data-webview-hole className={BAR}>
        <AlertCircle className="w-4 h-4 shrink-0 text-danger" aria-hidden />
        <span className="text-[12px] text-text-200 leading-snug">
          <span className="font-medium text-text-100">{td.errorTitle}</span> {s.message}
        </span>
        <Button variant="ghost" icon aria-label={t.modals.close} onClick={dismissDemoError}>
          <X className="w-4 h-4" />
        </Button>
      </div>
    );
  }
  if (s.phase === "recording") {
    return (
      <div role="status" data-webview-hole className={BAR}>
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden>
          <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-60 animate-ping" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
        </span>
        <div className="flex flex-col min-w-0">
          <span className="flex items-center gap-2 text-[12.5px] font-medium text-text-100">
            {td.recording}
            <Elapsed since={s.startedAt} />
          </span>
          <span className="text-[11.5px] text-text-300 leading-snug">{td.recordingHint}</span>
        </div>
        <span className="flex items-center gap-1 shrink-0 text-[11.5px] text-text-300">
          {s.narrating ? <Mic className="w-3.5 h-3.5" aria-hidden /> : <MicOff className="w-3.5 h-3.5" aria-hidden />}
          {s.narrating ? td.narrating : td.noMic}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="ghost" onClick={discardDemo}>
            {td.discard}
          </Button>
          <Button variant="primary" onClick={() => void stopDemo()}>
            {td.finish}
          </Button>
        </div>
      </div>
    );
  }
  const busy = s.phase === "starting" ? td.starting : s.step === "transcribing" ? td.transcribing : td.stopping;
  return (
    <div role="status" data-webview-hole className={BAR}>
      <Loader2 className="w-4 h-4 shrink-0 text-accent animate-spin" aria-hidden />
      <span className="text-[12px] text-text-200 leading-snug">{busy}</span>
      {s.phase === "processing" && (
        <Button variant="ghost" onClick={discardDemo}>
          {td.discard}
        </Button>
      )}
    </div>
  );
}

function narrationNote(status: NarrationStatus, td: ReturnType<typeof useTranslations>["demo"]): string {
  switch (status) {
    case "done":
      return td.narrationService;
    case "none":
      return td.narrationNone;
    case "empty":
      return td.narrationEmpty;
    case "not-signed-in":
      return td.narrationNotSignedIn;
    case "failed":
      return td.narrationFailed;
  }
}

/** The frames picked to send, with a way to leave any out, the windows used and the narration
 *  (editable, or typed when there was none). */
function DemoReview({
  state,
  model,
  onSend,
}: {
  state: Review;
  model: string;
  onSend: (payload: SendPayload, displayText: string, chatId: string | null) => void;
}) {
  const t = useTranslations();
  const td = t.demo;
  const { id, demo, picks, excluded, narration, narrationStatus } = state;
  const [images, setImages] = useState<Record<number, string>>({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    for (const index of picks) {
      void demoFrame(id, index)
        .then((b64) => alive && setImages((prev) => ({ ...prev, [index]: `data:image/jpeg;base64,${b64}` })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [id, picks]);

  const byIndex = new Map(demo.frames.map((f) => [f.index, f]));
  const apps = [...new Set(demo.windows.map((w) => w.process))];
  const sendCount = picks.filter((i) => !excluded.includes(i)).length;

  const propose = async () => {
    setSending(true);
    try {
      await proposeSkill(onSend, model, td.proposeMessage);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onClose={discardDemo} className="max-w-2xl max-h-[85vh] flex flex-col">
      <DialogHeader>
        <Video className="w-4 h-4 text-accent" />
        <DialogTitle>{td.reviewTitle}</DialogTitle>
      </DialogHeader>
      <div className="px-4 pb-3 flex flex-col gap-4 overflow-y-auto custom-scrollbar min-h-0">
        <p className="text-[13px] text-text-300 leading-relaxed">
          {td.reviewIntro} {td.length.replace("{time}", clock(demo.durationMs))}
          {demo.hitLimit && <> {td.hitLimit}</>}
        </p>

        {apps.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-[12px] font-medium text-text-200">{td.apps}</h3>
            <div className="flex flex-wrap gap-1.5">
              {apps.map((app) => (
                <span key={app} className="rounded-[6px] bg-bg-200 px-2 py-0.5 text-[12px] text-text-200">
                  {app}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-1.5">
          <h3 className="text-[12px] font-medium text-text-200">{td.frames.replace("{count}", String(sendCount))}</h3>
          {picks.length === 0 ? (
            <p className="text-[12.5px] text-text-400">{td.noFrames}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {picks.map((index) => {
                const f = byIndex.get(index);
                const out = excluded.includes(index);
                const label = out ? td.putBack : td.leaveOut;
                return (
                  <div key={index} className="relative group">
                    <div className={cn("aspect-video overflow-hidden rounded border border-bg-300 bg-bg-200", out && "opacity-35")}>
                      {images[index] && <img src={images[index]} alt="" className="h-full w-full object-cover object-top" />}
                    </div>
                    <div className={cn("mt-1 flex items-center gap-1 text-[11px] text-text-400 min-w-0", out && "line-through")}>
                      <span className="font-mono tabular-nums shrink-0">{f ? clock(f.atMs) : ""}</span>
                      <span className="truncate">{f?.process}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFrame(index)}
                      aria-label={label}
                      aria-pressed={out}
                      className={cn(
                        "absolute right-1 top-1 rounded-[6px] bg-bg-100/90 border border-bg-300 px-1.5 py-0.5 text-[11px] text-text-200 hover:text-text-100 transition-opacity",
                        out ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                      )}
                    >
                      {label}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-1.5">
          <label htmlFor="demo-narration" className="text-[12px] font-medium text-text-200">
            {td.narration}
          </label>
          <textarea
            id="demo-narration"
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder={td.narrationPlaceholder}
            rows={5}
            className="w-full resize-y rounded-[6px] border border-bg-300 bg-bg-0 px-2.5 py-2 text-[13px] text-text-100 placeholder:text-text-400 outline-none focus:border-accent custom-scrollbar"
          />
          <p className="text-[11.5px] text-text-400">{narrationNote(narrationStatus, td)}</p>
        </section>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={discardDemo} disabled={sending}>
          {td.discard}
        </Button>
        <Button variant="primary" onClick={() => void propose()} disabled={sending || (sendCount === 0 && !narration.trim())}>
          {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
          {td.propose}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
