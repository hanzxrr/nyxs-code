import { useContext, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "@/lib/i18n";
import { DesignColors } from "@/lib/artifacts/design/designColors";
import { hexToHsv, hsvToHex, parseColor, withAlpha } from "@/lib/artifacts/design/colors";
import { EyeDropper } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";

interface EyeDropperLike {
  open: () => Promise<{ sRGBHex: string }>;
}

const CHECKER = "repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 8px 8px";

/** A strip the pointer or the arrow keys move along (the hue and alpha sliders). */
function Track({ value, label, background, onChange }: { value: number; label: string; background: string; onChange: (v: number) => void }) {
  const set = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && set(e)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.01;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(1, value + step));
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(0, value - step));
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      className="relative h-3 w-full cursor-pointer rounded-full outline-none ring-1 ring-black/10 focus-visible:ring-2 focus-visible:ring-accent"
      style={{ background }}
    >
      <span className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/20" style={{ left: `${value * 100}%` }} />
    </div>
  );
}

/** Claude's color editor: Theme (the design's colors, searchable, and None) and Custom (the
 *  saturation and brightness area, hue, alpha, hex and percent, and the screen's eyedropper). */
export function ColorPopover({ value, onChange, onClear, none }: { value: string | null; onChange: (css: string) => void; onClear?: () => void; none?: string }) {
  const t = useTranslations().design as unknown as Record<string, string>;
  const used = useContext(DesignColors);
  const parsed = value ? parseColor(value) : null;
  const [tab, setTab] = useState<"theme" | "custom">(used.length ? "theme" : "custom");
  // The hue stays put while the color is grey (where it can't be read back from the hex).
  const [hsv, setHsv] = useState(() => hexToHsv(parsed?.hex ?? "#000000"));
  const [alpha, setAlpha] = useState(parsed && parsed.alpha > 0 ? parsed.alpha : 1);
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
  const emit = (h: { h: number; s: number; v: number }, a = alpha) => {
    setHsv(h);
    onChange(withAlpha(hsvToHex(h.h, h.s, h.v), a));
  };
  const pickArea = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    emit({ h: hsv.h, s: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), v: 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) });
  };
  const areaKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    emit({ h: hsv.h, s: Math.max(0, Math.min(1, hsv.s + d[0])), v: Math.max(0, Math.min(1, hsv.v + d[1])) });
  };
  const dropper = typeof window !== "undefined" && "EyeDropper" in window ? (window as unknown as { EyeDropper: new () => EyeDropperLike }).EyeDropper : null;
  const q = query.trim().toLowerCase().replace(/^#/, "");
  const shown = used.filter((c) => !q || c.toLowerCase().includes(q) || (parseColor(c)?.hex ?? "").includes(q));
  return (
    <div className="flex w-full flex-col gap-2 p-1">
      <div role="tablist" className="flex rounded-[6px] bg-bg-200 p-0.5">
        {(["theme", "custom"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("h-6 flex-1 rounded-[5px] text-[12px]", tab === k ? "bg-bg-0 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
            {k === "theme" ? t.colorTheme : t.colorCustom}
          </button>
        ))}
      </div>
      {tab === "theme" ? (
        <>
          <input
            value={query}
            placeholder={t.searchColors}
            aria-label={t.searchColors}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            className="h-7 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none focus:border-accent"
          />
          {onClear && (
            <button type="button" onClick={onClear} className={cn("flex h-7 items-center gap-2 rounded-[6px] px-1.5 text-left text-[12px] text-text-200 hover:bg-bg-200", !parsed?.alpha && "text-text-100")}>
              <span className="h-4 w-4 rounded-[4px] ring-1 ring-black/15" style={{ background: CHECKER }} />
              {none}
            </button>
          )}
          {shown.length > 0 && <p className="px-0.5 text-[11px] text-text-400">{t.inThisDesign}</p>}
          <div className="grid grid-cols-8 gap-1">
            {shown.slice(0, 48).map((c) => (
              <button key={c} type="button" aria-label={c} data-tooltip={c} onClick={() => onChange(c)} className={cn("h-6 w-6 rounded-[4px] ring-1 ring-black/15", parsed && parseColor(c)?.hex === parsed.hex && "ring-2 ring-accent")} style={{ background: c }} />
            ))}
          </div>
          {!shown.length && <p className="py-1 text-center text-[12px] text-text-400">{t.noMatches}</p>}
        </>
      ) : (
        <>
          <div
            role="slider"
            tabIndex={0}
            aria-label={t.saturationBrightness}
            aria-valuetext={hex}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pickArea(e);
            }}
            onPointerMove={(e) => e.buttons === 1 && pickArea(e)}
            onKeyDown={areaKey}
            className="relative h-36 w-full cursor-crosshair rounded-[6px] outline-none ring-1 ring-black/10 focus-visible:ring-2 focus-visible:ring-accent"
            style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h}, 100%, 50%))` }}
          >
            <span className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/30" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
          </div>
          <Track value={hsv.h / 360} label={t.hue} background="linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" onChange={(v) => emit({ ...hsv, h: Math.min(359, Math.round(v * 360)) })} />
          <Track
            value={alpha}
            label={t.alpha}
            background={`linear-gradient(to right, transparent, ${hex}), ${CHECKER}`}
            onChange={(v) => {
              setAlpha(v);
              onChange(withAlpha(hex, v));
            }}
          />
          <div className="flex items-center gap-1">
            <input
              aria-label={t.hexColor}
              value={typed ?? hex.replace("#", "").toUpperCase()}
              onFocus={() => setTyped(hex.replace("#", "").toUpperCase())}
              onChange={(e) => setTyped(e.target.value)}
              onBlur={() => {
                const h = `#${(typed ?? "").replace(/^#/, "")}`.toLowerCase();
                setTyped(null);
                if (/^#[0-9a-f]{6}$/.test(h)) emit(hexToHsv(h));
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="h-7 min-w-0 flex-1 rounded-[6px] border border-bg-300 bg-bg-0 px-2 font-mono text-[12px] uppercase text-text-100 outline-none focus:border-accent"
            />
            <div className="flex h-7 w-16 items-center rounded-[6px] border border-bg-300 bg-bg-0 px-2 focus-within:border-accent">
              <input
                aria-label={t.alphaPercent}
                inputMode="numeric"
                value={Math.round(alpha * 100)}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0));
                  setAlpha(n / 100);
                  onChange(withAlpha(hex, n / 100));
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className="w-full min-w-0 bg-transparent text-right text-[12px] text-text-100 outline-none"
              />
              <span className="pl-0.5 text-[12px] text-text-400">%</span>
            </div>
            {dropper && (
              <button
                type="button"
                aria-label={t.pickColorFromScreen}
                data-tooltip={t.pickColorFromScreen}
                onClick={() =>
                  void new dropper()
                    .open()
                    .then((r) => emit(hexToHsv(r.sRGBHex.toLowerCase())))
                    .catch(() => {})
                }
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-200 hover:text-text-100"
              >
                <EyeDropper className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
