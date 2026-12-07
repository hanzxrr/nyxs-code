import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { TEXT_TEMPLATES, textTemplateClip, type TextTemplate } from "@/lib/video/textPresets";
import { applyEasing } from "@/lib/video/timelineSchema";
import { getPlayhead, getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import { setClipDragData } from "../timeline/dnd";
import { focusClipText } from "./textActions";
// The two template fonts the app doesn't ship (Inter it does), local: the CSP keeps Google Fonts out.
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/playfair-display/latin-700.css";

/** The Text tab: animated title templates, each one ordinary text clip to type over. */
export function TextsPanel() {
  const t = useTranslations().videoLibrary;
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = TEXT_TEMPLATES.filter((k) => !q || t.textTemplates[k].toLowerCase().includes(q) || k.replace(/-/g, " ").includes(q));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.texts}</span>
      </div>
      <div className="shrink-0 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t.searchTexts}
            aria-label={t.searchTexts}
            className="h-6 w-full rounded-[6px] border border-bg-300 bg-bg-0 pl-7 pr-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent/70"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {shown.length === 0 ? (
          <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noText}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((k) => (
              <TextCard key={k} template={k} label={t.textTemplates[k]} sample={t.textSamples[k]} />
            ))}
          </div>
        )}
        <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.textHint}</p>
      </div>
    </div>
  );
}

/** The clip a card makes on the open composition, with its sample in the user's language. */
function templateClip(template: TextTemplate, sample: string, from: number) {
  const s = getTimelineState();
  const comp = s.timeline?.compositions.find((c) => c.id === s.compositionId);
  return comp ? textTemplateClip(template, comp, { text: sample, from }) : null;
}

/** The card's sample, drawn small: the look of each template on a 99-px-wide picture. */
const LOOKS: Record<TextTemplate, { box: string; text: CSSProperties }> = {
  "big-title": { box: "left-1/2 top-1/2", text: { font: "900 16px Inter", color: "#fff", letterSpacing: "-0.5px", textShadow: "0 2px 8px rgba(0,0,0,.5)" } },
  "lower-third": { box: "left-[6%] bottom-[14%]", text: { font: "600 8px Inter", color: "#fff", background: "rgba(0,0,0,.6)", padding: "3px 5px", borderRadius: 3 } },
  typewriter: { box: "left-1/2 top-1/2", text: { font: "500 10px 'JetBrains Mono'", color: "#fff" } },
  "word-by-word": { box: "left-1/2 top-1/2", text: { font: "800 11px Inter", color: "#FFD60A", WebkitTextStroke: "0.6px #000" } },
  quote: { box: "left-1/2 top-1/2", text: { font: "700 11px 'Playfair Display'", color: "#fff" } },
  tag: { box: "left-[7%] top-[12%]", text: { font: "700 7.5px Inter", color: "#fff", background: "#2a78d6", padding: "2px 5px", borderRadius: 3, letterSpacing: "1px" } },
  "big-number": { box: "left-1/2 top-1/2", text: { font: "900 20px Inter", color: "#22c55e", letterSpacing: "-0.5px" } },
  "call-to-action": { box: "left-1/2 bottom-[14%]", text: { font: "700 10px Inter", color: "#fff", background: "#ff0033", padding: "3px 8px", borderRadius: 3 } },
};
const CENTERED: readonly TextTemplate[] = ["big-title", "typewriter", "word-by-word", "quote", "big-number", "call-to-action"];
/** Px of the engine's 1080-px moves on the 99-px card. */
const K = 99 / 1080;
const FPS = 30;
const CLIP = 90;
const LOOP = CLIP + 20;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The sample at `frame` of the clip, as engine/text.tsx animates it. */
function sampleAt(template: TextTemplate, text: string, frame: number): { style: CSSProperties; body: ReactNode } {
  const clip = textTemplateClip(template, { width: 1080, height: 1920, fps: FPS }, { text });
  const inA = clip.animation!.in!;
  const outA = clip.animation!.out!;
  const inP = clamp01(frame / inA.durationInFrames);
  const outP = clamp01((frame - (CLIP - outA.durationInFrames)) / outA.durationInFrames);
  const e = applyEasing("ease-out", inP);
  const away = 1 - e;
  const out = 1 - applyEasing("ease-in", outP);
  let opacity = e * out;
  let transform = "";
  let filter = "";
  switch (inA.kind) {
    case "scale":
      transform = `scale(${0.6 + 0.4 * e})`;
      break;
    case "slide-up":
      transform = `translateY(${away * 60 * K}px)`;
      break;
    case "slide-right":
      transform = `translateX(${-away * 80 * K}px)`;
      break;
    case "blur":
      filter = `blur(${away * 24 * K}px)`;
      break;
    default:
      opacity = out;
  }
  let body: ReactNode = clip.text;
  if (inA.kind === "typewriter") {
    const chars = Array.from(clip.text);
    const shown = Math.floor(chars.length * inP);
    body = (
      <>
        {chars.slice(0, shown).join("")}
        <span style={{ visibility: "hidden" }}>{chars.slice(shown).join("")}</span>
      </>
    );
  } else if (inA.kind === "words") {
    const words = clip.text.split(" ");
    body = words.map((w, i) => {
      const s = applyEasing("ease-out", clamp01((inP - (words.length > 1 ? (i / (words.length - 1)) * 0.6 : 0)) / 0.4));
      return (
        <span key={i} style={{ display: "inline-block", opacity: s, transform: `translateY(${(1 - s) * 0.4}em)` }}>
          {w}
          {i < words.length - 1 ? " " : ""}
        </span>
      );
    });
  }
  return { style: { opacity, transform: `${CENTERED.includes(template) ? "translate(-50%, -50%) " : ""}${transform}`, filter }, body };
}

function TextCard({ template, label, sample }: { template: TextTemplate; label: string; sample: string }) {
  const [hovered, setHovered] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!hovered) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      setTick(Math.min(CLIP, Math.floor(((now - start) / 1000) * FPS) % LOOP));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hovered]);

  const look = LOOKS[template];
  // At rest the card shows the title in full; hovered, it plays from the start.
  const { style, body } = sampleAt(template, sample, hovered ? tick : Math.round(CLIP / 2));
  const add = () => {
    const clip = templateClip(template, sample, getPlayhead());
    if (clip && timelineActions.placeClip(clip, null)) focusClipText();
  };

  return (
    <div
      draggable
      onMouseEnter={() => {
        setTick(0);
        setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onDragStart={(e) => {
        const clip = templateClip(template, sample, 0);
        if (clip) setClipDragData(e.dataTransfer, clip);
      }}
      onDoubleClick={add}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div className="relative aspect-video overflow-hidden bg-[#1a1a1a]">
        <div className="absolute inset-0 bg-[linear-gradient(180deg,#3b5878_0%,#d98b5f_58%,#2c2a28_58%,#1e1d1c_100%)]" />
        <div className="absolute inset-0 bg-black/35" />
        <div className={cn("absolute whitespace-nowrap leading-[1.1]", look.box)} style={{ ...look.text, ...style }}>
          {body}
        </div>
      </div>
      <div className="truncate px-1.5 py-1 text-[11.5px] text-text-200">{label}</div>
    </div>
  );
}
