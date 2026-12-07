import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MOTION_CATEGORIES, MOTION_PRESET_LIST, motionOpacity, motionTransform, OLD_MOTION_PRESETS, type MotionCategory, type MotionPreset } from "@/lib/video/motionPresets";
import { resolveAnimatable, resolveTransform } from "@/lib/video/timelineSchema";
import { setMotionDragData } from "../timeline/dnd";
import { CategoryChips } from "./CategoryChips";
import { applyMotion, clearMotionNotice, selectedMotionClips, useMotionNotice } from "./motionActions";

/** The Motion tab: camera moves, played on their card while hovered, dropped on a clip. */
export function MotionPanel() {
  const t = useTranslations().videoLibrary;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<MotionCategory | null>(null);
  const notice = useMotionNotice();
  useEffect(() => () => clearMotionNotice(), []);
  const q = query.trim().toLowerCase();
  const found = MOTION_PRESET_LIST.filter(
    (p) => !q || t.motionPresets[p.id].toLowerCase().includes(q) || p.id.replace(/-/g, " ").includes(q) || t.motionCategories[p.category].toLowerCase().includes(q),
  );
  const counts = Object.fromEntries(MOTION_CATEGORIES.map((c) => [c, found.filter((p) => p.category === c).length])) as Record<MotionCategory, number>;
  const shown = found.filter((p) => !category || p.category === category);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.motion}</span>
      </div>
      <div className="shrink-0 space-y-1.5 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t.searchMotion}
            aria-label={t.searchMotion}
            className="h-6 w-full rounded-[6px] border border-bg-300 bg-bg-0 pl-7 pr-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent/70"
          />
        </div>
        <CategoryChips categories={MOTION_CATEGORIES} counts={counts} total={found.length} allLabel={t.allCategories} labels={t.motionCategories} value={category} onChange={setCategory} />
      </div>
      {notice && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-red-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-red-600 dark:text-red-400">
          <span className="min-w-0 flex-1 break-words">{notice.kind === "no-clip" ? t.motionNoClip : t.motionFailed.replace("{error}", notice.message)}</span>
          <button type="button" onClick={clearMotionNotice} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-red-500/10">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {shown.length === 0 ? (
          <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noMotion}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((p) => (
              <MotionCard key={p.id} preset={p.id} label={t.motionPresets[p.id]} badge={OLD_MOTION_PRESETS.includes(p.id) ? null : t.newBadge} />
            ))}
          </div>
        )}
        <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.motionHint}</p>
      </div>
    </div>
  );
}

/** The card's picture is a 16:9 "composition" this size; moves are drawn as a share of it. */
const CARD = { width: 160, height: 90, fps: 30 };
const FPS = 30;
/** Frames of the card's loop. A steady move goes there and back; a shake, a beat, an entrance or an exit plays from the start again. */
const LOOP = { frames: 72, punch: 48, punchAt: 19 };
const THERE_AND_BACK: readonly MotionPreset[] = ["push-in", "pull-out", "zoom-point", "zoom-rotate", "pan-right", "pan-left", "tilt-up", "tilt-down", "pan-diagonal", "ken-burns", "dutch-tilt"];

/** The card's look at `tick` frames since the hover began, from the preset's own keyframes. */
function cardLook(preset: MotionPreset, tick: number): { transform: string; opacity: string } {
  const punch = preset === "punch-zoom";
  const frames = punch ? LOOP.punch : LOOP.frames;
  const base = resolveTransform(undefined, 0, CARD);
  const tr = motionTransform(preset, base, frames, CARD, punch ? { at: LOOP.punchAt } : {});
  const op = motionOpacity(preset, 1, frames, FPS);
  let f = tick % (THERE_AND_BACK.includes(preset) ? 2 * (frames - 1) : frames);
  if (f >= frames) f = 2 * (frames - 1) - f;
  const now = resolveTransform(tr, f, CARD);
  const dx = ((now.x - CARD.width / 2) / CARD.width) * 100;
  const dy = ((now.y - CARD.height / 2) / CARD.height) * 100;
  return {
    transform: `translate(${dx.toFixed(3)}%, ${dy.toFixed(3)}%) rotate(${now.rotation.toFixed(3)}deg) scale(${now.scale.toFixed(4)})`,
    opacity: op ? String(resolveAnimatable(op, f)) : "",
  };
}

function MotionCard({ preset, label, badge }: { preset: MotionPreset; label: string; badge: string | null }) {
  const scene = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const el = scene.current;
    if (!el) return;
    const show = (tick: number) => {
      const look = cardLook(preset, tick);
      el.style.transform = look.transform;
      el.style.opacity = look.opacity;
    };
    if (!hovered) {
      show(0);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      show(Math.floor(((now - start) / 1000) * FPS));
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
      onDragStart={(e) => setMotionDragData(e.dataTransfer, preset)}
      onDoubleClick={() => applyMotion(preset, selectedMotionClips())}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div className="relative aspect-video overflow-hidden bg-[#1a1a1a]">
        <div ref={scene} className="absolute inset-0 bg-[linear-gradient(180deg,#3b5878_0%,#d98b5f_58%,#2c2a28_58%,#1e1d1c_100%)]">
          <span className="absolute left-[58%] top-[34%] aspect-square w-[14%] rounded-full bg-[#f3c78a]" />
          <span className="absolute bottom-[42%] left-[12%] h-[20%] w-[22%] bg-[#2a2c33] [clip-path:polygon(0_100%,50%_0,100%_100%)]" />
        </div>
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1 text-[11.5px] text-text-200">
        <span className="min-w-0 truncate">{label}</span>
        {badge && <span className="shrink-0 text-[10.5px] text-accent">{badge}</span>}
      </div>
    </div>
  );
}
