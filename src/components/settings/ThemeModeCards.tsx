import { Check } from "lucide-react";
import { THEMES, type ThemePalette, type ThemePreference } from "@/lib/theme";
import { derivePalette, useThemeColors } from "@/lib/themeColors";

export type ThemeCardOption = { id: ThemePreference; label: string };

/** A small Nyxs window in a theme's colors: sidebar rows, the chat panel and the composer with
 *  its accent dot. `clip` cuts it to a polygon, so "Auto" can lay dark over light. */
function ThemeMiniature({ p, clip }: { p: ThemePalette; clip?: string }) {
  return (
    <div
      className="absolute inset-0 flex gap-2 p-[9px]"
      style={{ background: p["bg-0"], clipPath: clip }}
      aria-hidden
    >
      <div className="flex w-[32%] flex-col gap-[5px] pt-[3px]">
        <span className="h-1 w-4/5 rounded-[2px]" style={{ background: p["bg-300"] }} />
        <span className="h-1 w-3/5 rounded-[2px] opacity-70" style={{ background: p["bg-300"] }} />
        <span className="h-1 w-2/3 rounded-[2px] opacity-70" style={{ background: p["bg-300"] }} />
      </div>
      <div
        className="flex flex-1 flex-col items-center justify-center gap-[9px] rounded border"
        style={{ background: p["bg-100"], borderColor: p["bg-300"] }}
      >
        <span className="h-1 w-2/5 rounded-[2px]" style={{ background: p["bg-300"] }} />
        <span
          className="flex h-[13px] w-[78%] items-center justify-end rounded-[4px] border px-[3px]"
          style={{ background: p["bg-100"], borderColor: p["bg-300"] }}
        >
          <span className="h-[7px] w-[7px] rounded-full" style={{ background: p.accent }} />
        </span>
      </div>
    </div>
  );
}

/** The appearance choice as cards that preview each theme. Light and dark are drawn in the
 *  colors the user set for them (Settings' theme card), so the preview matches the app. */
export function ThemeModeCards({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ThemeCardOption[];
  value: ThemePreference;
  onChange: (id: ThemePreference) => void;
  ariaLabel: string;
}) {
  const colors = useThemeColors();
  const light = derivePalette("light", colors.light).palette;
  const dark = derivePalette("dark", colors.dark).palette;
  const palette = (id: ThemePreference): ThemePalette =>
    id === "light" ? light : id === "dark" ? dark : id === "auto" ? light : THEMES[id].palette;

  return (
    <div role="radiogroup" aria-label={ariaLabel} className="grid grid-cols-4 gap-3">
      {options.map((o) => {
        const selected = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.id)}
            className="group min-w-0 text-left outline-none"
          >
            <div
              className={`relative h-24 overflow-hidden rounded-[8px] border transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)] ${
                selected ? "border-2" : "border-bg-300 group-hover:border-text-500"
              }`}
              style={
                selected
                  ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent)" }
                  : undefined
              }
            >
              <ThemeMiniature p={palette(o.id)} />
              {o.id === "auto" && <ThemeMiniature p={dark} clip="polygon(62% 0, 100% 0, 100% 100%, 38% 100%)" />}
              {selected && (
                <span
                  className="absolute bottom-[7px] right-[7px] flex h-5 w-5 items-center justify-center rounded-full text-white"
                  style={{ background: "var(--accent)" }}
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              )}
            </div>
            <div className={`mt-2 truncate text-[13px] ${selected ? "font-medium text-text-100" : "text-text-200"}`}>
              {o.label}
            </div>
          </button>
        );
      })}
    </div>
  );
}
