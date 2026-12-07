import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { COLOR_STYLES, colorStyleCss, OLD_COLOR_STYLES, type ColorStyle } from "@/lib/video/colorPresets";
import { setColorDragData } from "../timeline/dnd";
import { applyColor, clearColorNotice, selectedColorClips, useColorNotice } from "./colorActions";

/** The Color tab: ready colour looks made of the clips' own effects, dropped on a video or image clip. */
export function ColorPanel() {
  const t = useTranslations().videoLibrary;
  const [query, setQuery] = useState("");
  const notice = useColorNotice();
  useEffect(() => () => clearColorNotice(), []);
  const q = query.trim().toLowerCase();
  const shown = COLOR_STYLES.filter((s) => !q || t.colorStyles[s].toLowerCase().includes(q) || s.replace(/-/g, " ").includes(q));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.color}</span>
      </div>
      <div className="shrink-0 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t.searchColor}
            aria-label={t.searchColor}
            className="h-6 w-full rounded-[6px] border border-bg-300 bg-bg-0 pl-7 pr-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent/70"
          />
        </div>
      </div>
      {notice && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-red-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-red-600 dark:text-red-400">
          <span className="min-w-0 flex-1 break-words">{notice.kind === "no-clip" ? t.colorNoClip : t.colorFailed.replace("{error}", notice.message)}</span>
          <button type="button" onClick={clearColorNotice} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-red-500/10">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {shown.length === 0 ? (
          <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noColor}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((s) => (
              <ColorCard key={s} style={s} label={t.colorStyles[s]} badge={OLD_COLOR_STYLES.includes(s) ? null : t.newBadge} />
            ))}
          </div>
        )}
        <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.colorHint}</p>
      </div>
    </div>
  );
}

function ColorCard({ style, label, badge }: { style: ColorStyle; label: string; badge: string | null }) {
  const [hovered, setHovered] = useState(false);
  const look = colorStyleCss(style);
  return (
    <div
      draggable
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragStart={(e) => setColorDragData(e.dataTransfer, style)}
      onDoubleClick={() => applyColor(style, selectedColorClips())}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", hovered ? "border-text-400" : "border-bg-300")}
    >
      <div className="relative aspect-video overflow-hidden">
        {look.tints.length > 0 && (
          // The same SVG filters as the engine's TintDefs.
          <svg width="0" height="0" className="absolute" aria-hidden>
            <defs>
              {look.tints.map((f) => (
                <filter key={f.id} id={f.id} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
                  <feFlood floodColor={f.color} result="tint" />
                  <feBlend in="tint" in2="SourceGraphic" mode={f.blend} result="blended" />
                  <feComposite in="blended" in2="SourceGraphic" operator="arithmetic" k1={0} k2={f.amount} k3={1 - f.amount} k4={0} result="mixed" />
                  <feComposite in="mixed" in2="SourceAlpha" operator="in" />
                </filter>
              ))}
            </defs>
          </svg>
        )}
        <div className="absolute inset-0 bg-[linear-gradient(180deg,#4a7fb5_0%,#f0a35e_55%,#4f7a3a_55%,#2f4a24_100%)]" style={{ filter: look.filter }}>
          <span className="absolute left-[62%] top-[26%] aspect-square w-[13%] rounded-full bg-[#ffd27a]" />
          <span className="absolute bottom-[45%] left-[10%] h-[22%] w-[28%] bg-[#3a4252] [clip-path:polygon(0_100%,50%_0,100%_100%)]" />
        </div>
        <div className="pointer-events-none absolute inset-0" style={{ background: look.vignette }} />
      </div>
      <div className="flex items-center gap-1 px-1.5 py-1 text-[11.5px] text-text-200">
        <span className="min-w-0 truncate">{label}</span>
        {badge && <span className="shrink-0 text-[10.5px] text-accent">{badge}</span>}
      </div>
    </div>
  );
}
