import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Film, Mic, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { ensureMicPermission, transcribeBlob, VoiceRecorder } from "@/lib/transcribe";
import { cn } from "@/lib/utils";
import type { VideoSelection } from "@/lib/video/editorSelection";
import { formatTimecode } from "../timecode";
import { selectionWhat, selectionWhen } from "../videoSelectionLabel";

/**
 * The box "Ask Nyxs…" opens where the user right-clicked: what goes with the message on top,
 * then what they write. Enter sends it to the chat with the selection taken at the click.
 */
export function AskNyxsBox({ x, y, selection, initialText, onSend, onClose }: { x: number; y: number; selection: VideoSelection; initialText?: string; onSend(text: string): void; onClose(): void }) {
  const t = useTranslations().videoTimeline;
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(initialText ?? "");
  const [recording, setRecording] = useState<"off" | "on" | "busy">("off");
  const recorder = useRef<VoiceRecorder | null>(null);
  // A box closed while recording lets the microphone go.
  useEffect(() => () => recorder.current?.cancel(), []);
  // Kept inside the window once its size is known, as the context menu is.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  }, [x, y]);

  const dictate = async () => {
    if (recording === "busy") return;
    if (recording === "on") {
      setRecording("busy");
      try {
        const said = (await transcribeBlob(await recorder.current!.stop())).trim();
        if (said) setText((cur) => `${cur}${cur && !/\s$/.test(cur) ? " " : ""}${said}`);
      } catch {
        // Nothing was heard or the service failed: the box keeps what was typed.
      }
      recorder.current = null;
      setRecording("off");
      return;
    }
    if (!(await ensureMicPermission())) return;
    const r = new VoiceRecorder();
    try {
      await r.start();
      recorder.current = r;
      setRecording("on");
    } catch {
      setRecording("off");
    }
  };

  const send = () => {
    const said = text.trim();
    if (!said) return;
    onSend(said);
    onClose();
  };
  const when = selectionWhen(selection, formatTimecode);

  return (
    <>
      <div className="fixed inset-0 z-[90]" onPointerDown={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-label={t.askNyxs}
        data-webview-hole
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed z-[91] w-[320px] rounded-[8px] border border-bg-300 bg-bg-100 p-2.5 shadow-2xl"
        style={{ left: x, top: y }}
      >
        <p className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[12px] text-text-400">
          <Film className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">
            {selectionWhat(selection, t)}
            {when && ` · ${when}`}
          </span>
        </p>
        <textarea
          autoFocus
          value={text}
          placeholder={t.askPlaceholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          rows={3}
          className="w-full resize-none rounded-[6px] border border-bg-300 bg-bg-0 p-2 text-[13px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent"
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            aria-label={recording === "on" ? t.askStopDictating : t.askDictate}
            aria-pressed={recording === "on"}
            data-tooltip={recording === "on" ? t.askStopDictating : t.askDictate}
            disabled={recording === "busy"}
            onClick={() => void dictate()}
            className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-bg-200 disabled:opacity-50", recording === "on" ? "text-[#d97757]" : "text-text-300 hover:text-text-100")}
          >
            <Mic className={cn("h-4 w-4", recording !== "off" && "animate-pulse")} />
          </button>
          <button type="button" onClick={onClose} aria-label={t.askCancel} className="ml-auto flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200">
            <X className="h-4 w-4" />
          </button>
          <button type="button" disabled={!text.trim()} onClick={send} aria-label={t.askSend} className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-text-100 text-bg-0 disabled:opacity-40">
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );
}
