import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useTranslations, type Translations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CAPTION_STYLES, CAPTION_STYLE_LABEL_KEY, captionCardLook, captionCardPosition, type CaptionStyleDef, type CaptionStyleId } from "@/lib/video/captionStyles";
import { captionNeedsWords, captionWords, type CaptionLookInput } from "@/lib/video/captionLook";
// The cards draw each style in its own font. The app's security policy doesn't load Google Fonts,
// so the faces the styles use come bundled, as Inter does (the video loads them from Google).
import "@fontsource/montserrat/latin-800.css";
import "@fontsource/montserrat/latin-900.css";
import "@fontsource/poppins/latin-700.css";
import "@fontsource/poppins/latin-800.css";
import "@fontsource/poppins/latin-900.css";
import "@fontsource/anton/latin-400.css";
import "@fontsource/bebas-neue/latin-400.css";
import "@fontsource/luckiest-guy/latin-400.css";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/space-mono/latin-700.css";
import "@fontsource/playfair-display/latin-600.css";
import { setCaptionStyleDragData } from "../timeline/dnd";
import { applyCaptionStyle, clearCaptionStyleNotice, useCaptionStyleNotice } from "./captionActions";

const LABEL_KEYS = CAPTION_STYLE_LABEL_KEY as Record<CaptionStyleId, keyof Translations["videoLibrary"]["captionStyles"]>;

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
const WORD_MS = 420;
const PHRASE = ["Esto", "lo", "cambia", "todo", "para", "siempre"];

/** How a page comes on screen, as the engine's `pageEnter`. */
function enterScale(animation: CaptionStyleDef["animation"], ageMs: number): { scale: number; opacity: number } {
  if (animation === "pop") return { scale: 0.72 + 0.28 * easeOut(ageMs / 160), opacity: Math.min(1, ageMs / 80) };
  if (animation === "bounce") {
    const k = Math.min(1, ageMs / 260);
    return { scale: k < 0.55 ? 0.55 + 0.6 * easeOut(k / 0.55) : 1.15 - 0.15 * easeOut((k - 0.55) / 0.45), opacity: Math.min(1, ageMs / 70) };
  }
  if (animation === "fade") return { scale: 1, opacity: Math.min(1, ageMs / 220) };
  return { scale: 1, opacity: 1 };
}

/** The sample phrase, paged and timed like transcribed words, drawn by the same `captionWords` as the video. */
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

  const per = def.maxWords ?? PHRASE.length;
  // Off the card the sample rests on its second word, without an effect resetting anything.
  const ms = hovered ? tick % ((PHRASE.length + 1) * WORD_MS) : WORD_MS * 1.5;
  const index = Math.min(PHRASE.length - 1, Math.floor(ms / WORD_MS));
  const first = Math.floor(index / per) * per;
  const tokens = PHRASE.slice(first, first + per).map((word, i) => ({
    text: i ? ` ${word}` : word,
    fromMs: (first + i) * WORD_MS,
    toMs: (first + i + 1) * WORD_MS,
  }));
  const age = hovered ? ms - first * WORD_MS : 1000;
  const enter = enterScale(def.animation, age);
  const look: CaptionLookInput = { mode: def.mode, highlightColor: def.highlight, active: def.active, dim: def.dim, reveal: def.reveal, gradient: def.gradient };
  const base = captionCardLook(def);
  const style = {
    ...base,
    opacity: enter.opacity,
    transform: [enter.scale !== 1 ? `scale(${enter.scale})` : "", base.transform ?? ""].join(" ").trim() || undefined,
  };

  if (def.animation === "typewriter") {
    return (
      <div style={style}>
        {tokens.map((token, i) => {
          const f = Math.max(0, Math.min(1, (ms - token.fromMs) / (token.toMs - token.fromMs)));
          const chars = Array.from(token.text);
          const n = Math.floor(chars.length * f);
          return (
            <span key={i} style={{ whiteSpace: "pre" }}>
              {chars.slice(0, n).join("")}
              <span style={{ visibility: "hidden" }}>{chars.slice(n).join("")}</span>
            </span>
          );
        })}
      </div>
    );
  }
  if (!captionNeedsWords(look)) return <div style={style}>{tokens.map((t) => t.text).join("")}</div>;
  return (
    <div style={style}>
      {captionWords(look, tokens, ms).map((word, i) => (
        <span key={i}>
          {word.space ? " " : null}
          <span style={word.css as React.CSSProperties}>
            {word.fill === undefined ? (
              word.text
            ) : (
              <span style={{ position: "relative", display: "inline-block" }}>
                {word.text}
                {word.fill > 0 && (
                  <span
                    aria-hidden
                    style={{ position: "absolute", left: 0, top: 0, color: word.fillColor, clipPath: `inset(-20% ${Math.round((1 - word.fill) * 1000) / 10}% -20% 0)` }}
                  >
                    {word.text}
                  </span>
                )}
              </span>
            )}
          </span>
        </span>
      ))}
    </div>
  );
}
