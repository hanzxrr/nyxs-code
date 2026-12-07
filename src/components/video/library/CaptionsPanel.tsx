import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useTranslations, type Translations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CAPTION_STYLES, captionCardLook, captionCardPosition, type CaptionStyleDef, type CaptionStyleId } from "@/lib/video/captionStyles";
import { setCaptionStyleDragData } from "../timeline/dnd";
import { applyCaptionStyle, clearCaptionStyleNotice, useCaptionStyleNotice } from "./captionActions";

const LABEL_KEYS: Record<CaptionStyleId, keyof Translations["videoLibrary"]["captionStyles"]> = {
  classic: "classic",
  yellow: "yellow",
  karaoke: "karaoke",
  "one-word": "oneWord",
  box: "box",
  podcast: "podcast",
  shorts: "shorts",
  serif: "serif",
  neon: "neon",
  typewriter: "typewriter",
  outline: "outline",
  minimal: "minimal",
};

/** The scene every card draws its sample on, so the styles compare like with like. */
const SCENE = "radial-gradient(120% 90% at 18% 8%, #5a6478 0%, rgba(90,100,120,0) 55%), linear-gradient(160deg, #3a4658 0%, #7a5a45 52%, #23262c 100%)";

/** The Subtitles tab: every ready-made style, played on its card while hovered, dropped or double-clicked. */
export function CaptionsPanel() {
  const t = useTranslations().videoLibrary;
  const names = t.captionStyles;
  const notice = useCaptionStyleNotice();
  useEffect(() => () => clearCaptionStyleNotice(), []);
  const error =
    notice?.kind === "error"
      ? notice.reason === "no-clip" ? t.captionNoClip
        : notice.reason === "not-signed-in" ? t.captionNotSignedIn
        : notice.reason === "no-speech" ? t.captionNoSpeech
        : notice.reason === "no-audio" ? t.captionNoAudio
        : t.captionFailed.replace("{error}", notice.message ?? "")
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.captions}</span>
      </div>
      {notice?.kind === "working" && (
        <div className="mx-2 mb-2 flex items-center gap-1.5 rounded-[6px] bg-bg-200 px-2 py-1.5 text-[11.5px] text-text-300">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
          <span className="min-w-0 flex-1">{t.captionWorking}</span>
        </div>
      )}
      {notice?.kind === "done" && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-bg-200 px-2 py-1.5 text-[11.5px] leading-snug text-text-200">
          <span className="min-w-0 flex-1 break-words">
            {notice.created ? t.captionCreated.replace("{words}", String(notice.words)) : t.captionStyled}
          </span>
          <button type="button" onClick={clearCaptionStyleNotice} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-bg-300">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      {error && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-red-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-red-600 dark:text-red-400">
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button type="button" onClick={clearCaptionStyleNotice} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-red-500/10">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        <div className="flex flex-col gap-1.5">
          {CAPTION_STYLES.map((def) => (
            <CaptionCard key={def.id} def={def} label={names[LABEL_KEYS[def.id]]} />
          ))}
        </div>
        <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.captionHint}</p>
      </div>
    </div>
  );
}

function CaptionCard({ def, label }: { def: CaptionStyleDef; label: string }) {
  const [hovered, setHovered] = useState(false);
  const place = captionCardPosition(def);
  return (
    <div
      draggable
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragStart={(e) => setCaptionStyleDragData(e.dataTransfer, def.id)}
      onDoubleClick={() => void applyCaptionStyle(def.id)}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div
        className={cn("relative flex h-[72px] overflow-hidden px-2", place === "mid" ? "items-center justify-center" : place === "low" ? "items-end justify-center pb-[7px]" : "items-end justify-center pb-[14px]")}
        style={{ background: SCENE }}
      >
        <Sample def={def} hovered={hovered} />
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1 text-[11.5px] text-text-200">
        <span className="min-w-0 truncate">{label}</span>
      </div>
    </div>
  );
}

const easeOut = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const WORD_MS = 520;

/** The sample phrase, drawn and played exactly as the style will on the video. */
function Sample({ def, hovered }: { def: CaptionStyleDef; hovered: boolean }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!hovered) return;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      setTick(now - start);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hovered]);

  const look = captionCardLook(def);
  // Off the card the sample rests at its first frame, without an effect resetting anything.
  const t = hovered ? tick : 0;
  const words = def.id === "one-word" ? ["¡Hola!"] : def.id === "shorts" ? ["Esto", "cambia"] : ["Esto", "cambia", "todo"];
  const active = hovered ? Math.floor(t / WORD_MS) % words.length : words.length - 1;
  const phase = (t % (WORD_MS * 1.6)) / WORD_MS;
  const typed = words.join(" ");
  const typedShown = hovered ? Math.min(typed.length, Math.floor((t % 2600) / 26)) : Math.round(typed.length * 0.62);

  let scale = 1;
  if (hovered && def.animation === "bounce") {
    const k = Math.min(1, phase / 0.55);
    scale = k < 0.55 ? 0.55 + 0.6 * easeOut(k / 0.55) : 1.15 - 0.15 * easeOut((k - 0.55) / 0.45);
  } else if (hovered && def.animation === "pop") {
    scale = 0.82 + 0.18 * easeOut(phase / 0.4);
  }

  const body = (() => {
    if (def.animation === "typewriter") {
      return (
        <>
          {typed.slice(0, typedShown)}
          {hovered && <span className="inline-block h-[11px] w-[6px] align-[-1px]" style={{ background: def.color }} />}
        </>
      );
    }
    if (def.mode === "line") {
      const text = def.id === "one-word" || def.id === "shorts" ? words[active] : words.join(" ");
      return text;
    }
    return words.map((word, i) => {
      const space = i > 0 ? " " : "";
      if (def.mode === "word-highlight") {
        return (
          <span key={i}>
            {space}
            <span style={{ color: i === active ? def.highlight : undefined }}>{word}</span>
          </span>
        );
      }
      // Karaoke: the word being sung fills left to right.
      const fill = i !== active ? (i < active ? 1 : 0) : hovered ? Math.min(1, phase / 1.6) : 0.55;
      return (
        <span key={i} style={{ position: "relative", whiteSpace: "pre" }}>
          {space}
          {word}
          {fill > 0 && (
            <span
              aria-hidden
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                color: def.highlight,
                clipPath: `inset(-20% ${Math.round((1 - fill) * 1000) / 10}% -20% 0)`,
              }}
            >
              {space}
              {word}
            </span>
          )}
        </span>
      );
    });
  })();

  return (
    <div style={{ ...look, transform: scale === 1 ? undefined : `scale(${scale})`, whiteSpace: "pre" }}>{body}</div>
  );
}
