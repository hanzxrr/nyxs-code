import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { applyEasing } from "@/lib/video/timelineSchema";
import { transitionLook, type Look } from "@/lib/video/transitionLook";
import { OLD_TRANSITION_PRESETS, TRANSITION_CATEGORIES, TRANSITION_PRESETS, type TransitionCategory, type TransitionPreset } from "@/lib/video/transitionPresets";
import { setTransitionDragData } from "../timeline/dnd";
import { CategoryChips } from "./CategoryChips";
import { applyTransition, clearTransitionNotice, selectedTransitionClips, useTransitionNotice } from "./transitionActions";

/** The Transitions tab: every card, played while hovered, dropped on the clip coming in. */
export function TransitionsPanel() {
  const t = useTranslations().videoLibrary;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TransitionCategory | null>(null);
  const notice = useTransitionNotice();
  useEffect(() => () => clearTransitionNotice(), []);
  const q = query.trim().toLowerCase();
  const found = TRANSITION_PRESETS.filter(
    (p) => !q || t.transitionCards[p.id].toLowerCase().includes(q) || p.id.replace(/-/g, " ").includes(q) || t.transitionCategories[p.category].toLowerCase().includes(q),
  );
  const counts = Object.fromEntries(TRANSITION_CATEGORIES.map((c) => [c, found.filter((p) => p.category === c).length])) as Record<TransitionCategory, number>;
  const shown = found.filter((p) => !category || p.category === category);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.transitions}</span>
      </div>
      <div className="shrink-0 space-y-1.5 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t.searchTransitions}
            aria-label={t.searchTransitions}
            className="h-6 w-full rounded-[6px] border border-bg-300 bg-bg-0 pl-7 pr-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent/70"
          />
        </div>
        <CategoryChips categories={TRANSITION_CATEGORIES} counts={counts} total={found.length} allLabel={t.allCategories} labels={t.transitionCategories} value={category} onChange={setCategory} />
      </div>
      {notice && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-red-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-red-600 dark:text-red-400">
          <span className="min-w-0 flex-1 break-words">{notice.kind === "no-clip" ? t.transitionNoClip : t.transitionFailed.replace("{error}", notice.message)}</span>
          <button type="button" onClick={clearTransitionNotice} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-red-500/10">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {shown.length === 0 ? (
          <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noTransition}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((p) => (
              <TransitionCard key={p.id} preset={p} label={t.transitionCards[p.id]} badge={OLD_TRANSITION_PRESETS.includes(p.id) ? null : t.newBadge} />
            ))}
          </div>
        )}
        <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.transitionHint}</p>
      </div>
    </div>
  );
}

const FPS = 30;
/** The card's loop, in frames: the first shot, the transition at its default length, the second shot. */
const LOOP = { hold: 15, length: 15, total: 60 };

function setLook(el: HTMLElement, look: Look) {
  el.style.opacity = look.opacity === undefined ? "" : String(look.opacity);
  el.style.transform = look.transform ?? "";
  el.style.transformOrigin = look.transformOrigin ?? "";
  el.style.filter = look.filter ?? "";
  el.style.clipPath = look.clipPath ?? "";
  el.style.maskImage = look.maskImage ?? "";
  el.style.setProperty("-webkit-mask-image", look.maskImage ?? "");
  el.style.maskComposite = look.maskComposite ?? "";
  el.style.setProperty("-webkit-mask-composite", look.maskComposite ? "source-in" : "");
}

function TransitionCard({ preset, label, badge }: { preset: TransitionPreset; label: string; badge: string | null }) {
  const view = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLDivElement>(null);
  const into = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const direction = "direction" in preset ? preset.direction : undefined;
    const draw = (tick: number) => {
      if (!view.current || !out.current || !into.current || !over.current) return;
      const f = tick % LOOP.total;
      const at = Math.max(0, Math.min(LOOP.length, f - LOOP.hold));
      const linear = at / LOOP.length;
      const p = applyEasing("ease-in-out", linear);
      const width = view.current.clientWidth || 99;
      setLook(out.current, transitionLook(preset.kind, "exiting", p, at, width, { t: linear, direction }));
      const look = transitionLook(preset.kind, "entering", p, at, width, { t: linear, direction });
      setLook(into.current, look);
      over.current.style.opacity = String(look.overlay?.opacity ?? 0);
      over.current.style.background = look.overlay?.background ?? "";
      over.current.style.mixBlendMode = look.overlay?.blend ?? "";
    };
    if (!hovered) {
      draw(0);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      draw(Math.floor(((now - start) / 1000) * FPS));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hovered, preset]);

  return (
    <div
      draggable
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragStart={(e) => setTransitionDragData(e.dataTransfer, preset.id)}
      onDoubleClick={() => applyTransition(preset.id, selectedTransitionClips())}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div ref={view} className="relative aspect-video overflow-hidden bg-[#1a1a1a] [perspective:300px]">
        <div ref={out} className="absolute inset-0 bg-[linear-gradient(180deg,#3b5878_0%,#d98b5f_58%,#2c2a28_58%,#1e1d1c_100%)] [backface-visibility:hidden]">
          <span className="absolute left-[58%] top-[34%] aspect-square w-[14%] rounded-full bg-[#f3c78a]" />
          <span className="absolute bottom-[42%] left-[12%] h-[20%] w-[22%] bg-[#2a2c33] [clip-path:polygon(0_100%,50%_0,100%_100%)]" />
        </div>
        <div ref={into} className="absolute inset-0 bg-[linear-gradient(180deg,#0f1b33_0%,#24406a_70%,#121722_70%,#0b0e14_100%)] [backface-visibility:hidden]">
          <span className="absolute left-[20%] top-[18%] aspect-square w-[10%] rounded-full bg-[#e8edf5]" />
          <span className="absolute bottom-[30%] left-[46%] h-[26%] w-[44%] bg-[#0b0e14] [clip-path:polygon(0_100%,0_40%,15%_40%,15%_10%,30%_10%,30%_55%,48%_55%,48%_0,62%_0,62%_35%,80%_35%,80%_20%,100%_20%,100%_100%)]" />
        </div>
        <div ref={over} className="pointer-events-none absolute inset-0 opacity-0" />
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1 text-[11.5px] text-text-200">
        <span className="min-w-0 truncate">{label}</span>
        {badge && <span className="shrink-0 text-[10.5px] text-accent">{badge}</span>}
      </div>
    </div>
  );
}
