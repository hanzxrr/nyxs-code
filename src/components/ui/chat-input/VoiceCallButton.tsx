import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { startVoiceCall, stopVoiceCall, toggleVoiceMute, useVoiceCall } from "@/lib/claudeVoice/call";

type T = ReturnType<typeof useTranslations>["chatInput"];

/** The text for a call's error code. */
function voiceErrorText(code: string, t: T): string {
  if (code === "not_signed_in") return t.voiceErrorSignIn;
  if (code === "rejected") return t.voiceErrorUnavailable;
  if (code === "no_mic") return t.voiceErrorNoMic;
  return t.voiceErrorGeneric;
}

/** Five bars, like the voice glyph's, that rise with whoever is talking. */
function LevelBars({ level }: { level: number }) {
  const shape = [0.35, 0.65, 1, 0.65, 0.35];
  const lift = Math.min(1, 0.25 + level * 1.6);
  return (
    <span className="flex h-4 items-center gap-[2px]" aria-hidden>
      {shape.map((s, i) => (
        <span key={i} className="w-[2px] rounded-full bg-current transition-[height] duration-100" style={{ height: `${Math.max(2, Math.round(16 * s * lift))}px` }} />
      ))}
    </span>
  );
}

const PILL = "inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium transition-colors active:scale-95 select-none";

/** The composer's voice call with Claude: a button that starts one, and while it runs, the
 *  microphone's switch and the call's pill (its level and Stop). One call at a time. */
export function VoiceCallButton({ chatId }: { chatId: string }) {
  const t = useTranslations().chatInput;
  const call = useVoiceCall();
  const here = call.chatId === chatId;
  const running = call.phase !== "idle" && call.phase !== "error";

  if (here && running && call.phase !== "connecting") {
    return (
      <div className="flex items-center gap-1 mb-0.5">
        <button
          type="button"
          onClick={toggleVoiceMute}
          aria-label={call.muted ? t.voiceModeUnmute : t.voiceModeMute}
          aria-pressed={call.muted}
          className={cn(
            "inline-flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors active:scale-95",
            call.muted ? "text-danger bg-danger/10 hover:bg-danger/15" : "text-text-200 hover:text-text-100 hover:bg-bg-200",
          )}
        >
          <ClaudeIcon name={call.muted ? "MicrophoneSlash" : "Microphone"} className="w-4 h-4" />
        </button>
        <button type="button" onClick={stopVoiceCall} className={cn(PILL, "bg-accent text-white hover:bg-accent/90")}>
          <LevelBars level={call.level} />
          {t.voiceModeStop}
        </button>
      </div>
    );
  }
  if (here && call.phase === "connecting") {
    return (
      <div className="flex items-center mb-0.5">
        <button type="button" onClick={stopVoiceCall} className={cn(PILL, "bg-bg-200 text-accent hover:bg-bg-300 animate-pulse")}>
          <ClaudeIcon name="Voice" className="w-4 h-4" />
          {t.voiceModeCancel}
        </button>
      </div>
    );
  }
  const error = here && call.phase === "error" && call.error ? voiceErrorText(call.error, t) : null;
  const elsewhere = !here && running;
  return (
    <div className="group/voice relative flex items-center mb-0.5">
      {error ? (
        <span role="status" className="app-tooltip pointer-events-none absolute bottom-full right-0 mb-2 w-max max-w-[16rem] whitespace-normal px-2.5 py-1.5 text-left text-[12px] shadow-xl z-50">
          {error}
        </span>
      ) : (
        !elsewhere && (
          <span className="app-tooltip pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/voice:block w-max px-2.5 py-1.5 text-[12px] font-semibold shadow-xl z-50">
            {t.voiceMode}
          </span>
        )
      )}
      <button
        type="button"
        onClick={() => void startVoiceCall(chatId)}
        disabled={elsewhere}
        aria-label={t.voiceMode}
        className={cn(
          "inline-flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors active:scale-95 disabled:opacity-40",
          error ? "text-danger" : "text-text-400 hover:text-text-200 hover:bg-bg-200",
        )}
      >
        <ClaudeIcon name="Voice" className="w-4 h-4" />
      </button>
    </div>
  );
}
