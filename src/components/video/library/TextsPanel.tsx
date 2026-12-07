import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { OLD_TEXT_TEMPLATES, TEXT_CATEGORIES, TEXT_TEMPLATE_LIST, textTemplateClip, type TextCategory, type TextTemplate } from "@/lib/video/textPresets";
import { boxLook, countdownText, countText, fxLayer, gradientFill, TEXT_FX, type TextFx } from "@/lib/video/textLook";
import { applyEasing, type TextClip } from "@/lib/video/timelineSchema";
import { getPlayhead, getTimelineState, timelineActions } from "@/lib/video/timelineStore";
import { setClipDragData } from "../timeline/dnd";
import { CategoryChips } from "./CategoryChips";
import { focusClipText } from "./textActions";
// The two template fonts the app doesn't ship (Inter it does), local: the CSP keeps Google Fonts out.
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/playfair-display/latin-700.css";

/** The Text tab: animated title templates, each one ordinary text clip to type over. */
export function TextsPanel() {
  const t = useTranslations().videoLibrary;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TextCategory | null>(null);
  const q = query.trim().toLowerCase();
  const found = TEXT_TEMPLATE_LIST.filter(
    (k) => !q || t.textTemplates[k.id].toLowerCase().includes(q) || k.id.replace(/-/g, " ").includes(q) || t.textCategories[k.category].toLowerCase().includes(q),
  );
  const counts = Object.fromEntries(TEXT_CATEGORIES.map((c) => [c, found.filter((k) => k.category === c).length])) as Record<TextCategory, number>;
  const shown = found.filter((k) => !category || k.category === category);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.texts}</span>
      </div>
      <div className="shrink-0 space-y-1.5 px-2 pb-2">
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
        <CategoryChips categories={TEXT_CATEGORIES} counts={counts} total={found.length} allLabel={t.allCategories} labels={t.textCategories} value={category} onChange={setCategory} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {shown.length === 0 ? (
          <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noText}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((k) => (
              <TextCard key={k.id} template={k.id} label={t.textTemplates[k.id]} sample={t.textSamples[k.id]} badge={OLD_TEXT_TEMPLATES.includes(k.id) ? null : t.newBadge} />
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

/** The first eight cards as approved, drawn by hand on the 99-px-wide picture. */
const LOOKS: Partial<Record<TextTemplate, { box: string; text: CSSProperties }>> = {
  "big-title": { box: "left-1/2 top-1/2", text: { font: "900 16px 'Inter Variable', sans-serif", color: "#fff", letterSpacing: "-0.5px", textShadow: "0 2px 8px rgba(0,0,0,.5)" } },
  "lower-third": { box: "left-[6%] bottom-[14%]", text: { font: "600 8px 'Inter Variable', sans-serif", color: "#fff", background: "rgba(0,0,0,.6)", padding: "3px 5px", borderRadius: 3 } },
  typewriter: { box: "left-1/2 top-1/2", text: { font: "500 10px 'JetBrains Mono', monospace", color: "#fff" } },
  "word-by-word": { box: "left-1/2 top-1/2", text: { font: "800 11px 'Inter Variable', sans-serif", color: "#FFD60A", WebkitTextStroke: "0.6px #000" } },
  quote: { box: "left-1/2 top-1/2", text: { font: "700 11px 'Playfair Display', serif", color: "#fff" } },
  tag: { box: "left-[7%] top-[12%]", text: { font: "700 7.5px 'Inter Variable', sans-serif", color: "#fff", background: "#2a78d6", padding: "2px 5px", borderRadius: 3, letterSpacing: "1px" } },
  "big-number": { box: "left-1/2 top-1/2", text: { font: "900 20px 'Inter Variable', sans-serif", color: "#22c55e", letterSpacing: "-0.5px" } },
  "call-to-action": { box: "left-1/2 bottom-[14%]", text: { font: "700 10px 'Inter Variable', sans-serif", color: "#fff", background: "#ff0033", padding: "3px 8px", borderRadius: 3 } },
};

/** The newer cards: the template's own style, at this share of its size on a short side of 1080. */
const CARD_SCALE = 0.14;
const PLACES: Record<string, string> = {
  center: "left-1/2 top-1/2",
  "lower-left": "left-[6%] bottom-[14%]",
  "top-left": "left-[7%] top-[12%]",
  "lower-center": "left-1/2 bottom-[14%]",
  "lower-middle": "left-1/2 top-[68%]",
};

function placeOf(clip: TextClip): string {
  const tr = clip.transform!;
  if (tr.anchor === "top-left") return tr.y === Math.round(1920 * 0.12) ? "top-left" : "lower-left";
  const y = typeof tr.y === "number" ? tr.y / 1920 : 0.5;
  return y > 0.8 ? "lower-center" : y > 0.6 ? "lower-middle" : "center";
}

/** The look of a newer card from its clip's style, scaled down. */
function derivedLook(clip: TextClip): { box: string; text: CSSProperties } {
  const s = clip.style;
  const px = (v: number) => `${(v * CARD_SCALE).toFixed(2)}px`;
  const text: CSSProperties = {
    // The app bundles Inter as "Inter Variable": plain "Inter" fell back to a serif face.
    fontFamily: s.fontFamily === "Inter" ? "'Inter Variable', sans-serif" : `'${s.fontFamily}', 'Inter Variable', sans-serif`,
    fontWeight: s.fontWeight,
    fontSize: px(s.fontSize),
    color: s.color,
    textAlign: s.align,
    lineHeight: s.lineHeight,
    ...(s.letterSpacing ? { letterSpacing: px(s.letterSpacing) } : {}),
    ...(s.shadow ? { textShadow: s.shadow.includes("em") ? s.shadow : "0 2px 8px rgba(0,0,0,.5)" } : {}),
    ...(s.stroke ? { WebkitTextStroke: `0.6px ${s.stroke}`, paintOrder: "stroke fill" } : {}),
    ...(s.background ? { background: s.background, padding: s.padding ? px(s.padding) : undefined, borderRadius: s.radius ? 3 : undefined } : {}),
  };
  return { box: PLACES[placeOf(clip)], text };
}

const K = 99 / 1080;
const FPS = 30;
const LOOP_TAIL = 20;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The sample at `frame` of the clip, as engine/text.tsx animates it (textLook.ts for the newer effects). */
function sampleAt(clip: TextClip, frame: number, centred: boolean): { style: CSSProperties; body: ReactNode; under: CSSProperties | null; over: CSSProperties | null; tail: CSSProperties | null; box: CSSProperties } {
  const inA = clip.animation!.in!;
  const outA = clip.animation!.out!;
  const inP = clamp01(frame / inA.durationInFrames);
  const outP = clamp01((frame - (clip.durationInFrames - outA.durationInFrames)) / outA.durationInFrames);
  const block = (kind: string, p: number, entering: boolean) => {
    const e = entering ? applyEasing("ease-out", p) : 1 - applyEasing("ease-in", 1 - p);
    const away = 1 - e;
    const sign = entering ? 1 : -1;
    switch (kind) {
      case "fade":
        return { opacity: e, transform: "", filter: "" };
      case "scale":
        return { opacity: e, transform: `scale(${0.6 + 0.4 * e})`, filter: "" };
      case "slide-up":
        return { opacity: e, transform: `translateY(${sign * away * 60 * K}px)`, filter: "" };
      case "slide-right":
        return { opacity: e, transform: `translateX(${-sign * away * 80 * K}px)`, filter: "" };
      case "slide-left":
        return { opacity: e, transform: `translateX(${sign * away * 80 * K}px)`, filter: "" };
      case "blur":
        return { opacity: e, transform: "", filter: `blur(${away * 24 * K}px)` };
      default:
        return { opacity: 1, transform: "", filter: "" };
    }
  };
  const a = block(inA.kind, inP, true);
  const b = block(outA.kind, 1 - outP, false);
  const fx = TEXT_FX.includes(inA.kind as TextFx) ? (inA.kind as TextFx) : null;
  const fxShown = fx ? applyEasing("ease-out", inP) * (outA.kind === fx ? 1 - applyEasing("ease-in", outP) : 1) : 1;
  const text = fx === "count" ? countText(clip.text, fxShown) : fx === "countdown" ? countdownText(clip.text, inP) : clip.text;
  let body: ReactNode = text;
  if (inA.kind === "typewriter" || outA.kind === "typewriter") {
    const chars = Array.from(text);
    let shown = chars.length;
    if (inA.kind === "typewriter") shown = Math.min(shown, Math.floor(chars.length * inP));
    if (outA.kind === "typewriter") shown = Math.min(shown, Math.ceil(chars.length * (1 - outP)));
    body = (
      <>
        {chars.slice(0, shown).join("")}
        <span style={{ visibility: "hidden" }}>{chars.slice(shown).join("")}</span>
      </>
    );
  } else if (inA.kind === "words") {
    const parts = text.split(/(\s+)/);
    const count = parts.filter((p) => p.trim() !== "").length;
    let wi = 0;
    body = parts.map((part, i) => {
      if (part.trim() === "") return part;
      const idx = wi++;
      const s = applyEasing("ease-out", clamp01((inP - (count > 1 ? (idx / (count - 1)) * 0.6 : 0)) / 0.4));
      return (
        <span key={i} style={{ display: "inline-block", whiteSpace: "pre", opacity: s, transform: `translateY(${(1 - s) * 0.4}em)` }}>
          {part}
        </span>
      );
    });
  }
  if (clip.style.gradient) body = <span style={gradientFill(clip.style.gradient) as CSSProperties}>{body}</span>;
  const layer = fx ? fxLayer(fx, fxShown, { text: clip.style.color, marker: clip.style.background }) : null;
  const shape = boxLook(clip.style.box, clip.style.background);
  const rotate = typeof clip.transform?.rotation === "number" && clip.transform.rotation ? ` rotate(${clip.transform.rotation}deg)` : "";
  const transforms = [centred ? "translate(-50%, -50%)" : "", a.transform, b.transform].filter(Boolean).join(" ") + rotate;
  return {
    style: { opacity: (inA.kind === "typewriter" || inA.kind === "words" || fx ? 1 : a.opacity) * b.opacity, transform: transforms, filter: [a.filter, b.filter].filter(Boolean).join(" ") },
    body,
    under: layer?.behind ? (layer.css as CSSProperties) : null,
    over: layer && !layer.behind ? (layer.css as CSSProperties) : null,
    tail: shape.tail as CSSProperties | null,
    box: { ...(shape.box as CSSProperties), ...(fx === "highlight" ? { background: "transparent" } : {}) },
  };
}

function TextCard({ template, label, sample, badge }: { template: TextTemplate; label: string; sample: string; badge: string | null }) {
  const [hovered, setHovered] = useState(false);
  const [tick, setTick] = useState(0);
  const clip = textTemplateClip(template, { width: 1080, height: 1920, fps: FPS }, { text: sample });
  const loop = clip.durationInFrames + LOOP_TAIL;

  useEffect(() => {
    if (!hovered) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      setTick(Math.min(clip.durationInFrames, Math.floor(((now - start) / 1000) * FPS) % loop));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hovered, clip.durationInFrames, loop]);

  const look = LOOKS[template] ?? derivedLook(clip);
  const centred = look.box.includes("left-1/2");
  // At rest the card shows the title in full; hovered, it plays from the start.
  const { style, body, under, over, tail, box } = sampleAt(clip, hovered ? tick : clip.animation!.in!.durationInFrames + 2, centred);
  const add = () => {
    const placed = templateClip(template, sample, getPlayhead());
    if (placed && timelineActions.placeClip(placed, null)) focusClipText();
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
        const placed = templateClip(template, sample, 0);
        if (placed) setClipDragData(e.dataTransfer, placed);
      }}
      onDoubleClick={add}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div className="relative aspect-video overflow-hidden bg-[#1a1a1a]">
        <div className="absolute inset-0 bg-[linear-gradient(180deg,#3b5878_0%,#d98b5f_58%,#2c2a28_58%,#1e1d1c_100%)]" />
        <div className="absolute inset-0 bg-black/35" />
        <div className={cn("absolute whitespace-pre leading-[1.1]", look.box)} style={{ ...look.text, ...box, ...style }}>
          <div style={{ position: "relative" }}>
            {under && <span style={under} />}
            <span style={{ position: "relative" }}>{body}</span>
            {over && <span style={over} />}
          </div>
          {tail && <span style={tail} />}
        </div>
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1 text-[11.5px] text-text-200">
        <span className="min-w-0 truncate">{label}</span>
        {badge && <span className="shrink-0 text-[10.5px] text-accent">{badge}</span>}
      </div>
    </div>
  );
}
