import { useRef, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { setAppearance, useAppearance, type TranscriptTextSize } from "@/lib/appearance";
import { useTranslations } from "@/lib/i18n";
import { THEMES, THEME_ORDER, resolveTheme, useTheme, type ThemeId, type ThemePreference } from "@/lib/theme";
import { PRESETS, derivePalette, setModeColor, useThemeColors, type ThemeMode } from "@/lib/themeColors";
import { cn } from "@/lib/utils";
import { setCustomTheme } from "@/themes";
import { StepColumn, StepIntro } from "./StepIntro";

/** Accents offered on top of the theme's own, one shade per mode so both stay readable. */
const ACCENTS = [
  { id: "violet", light: "#7C5CF0", dark: "#9D85F5" },
  { id: "green", light: "#2F9E6A", dark: "#4CC38A" },
  { id: "orange", light: "#D9772B", dark: "#EB9A55" },
  { id: "pink", light: "#D6508C", dark: "#EB7AAE" },
  { id: "graphite", light: "#5F5E59", dark: "#B4B3AD" },
] as const;

const SIZES: TranscriptTextSize[] = ["small", "medium", "large"];

/** Page 2: the theme (applied to the whole window as it's picked, ↑ ↓ and 1–4 move through
 *  them), an accent for light and dark, and the chat's text size. */
export function StyleStep() {
  const tr = useTranslations();
  const t = tr.onboarding;
  const a = tr.settings.appearance;
  const sizes = tr.codeSettings;
  const { preference, resolved, setPreference } = useTheme();
  const colors = useThemeColors();
  const { transcriptTextSize } = useAppearance();
  const options = useRef(new Map<ThemePreference, HTMLButtonElement>());

  const label = (id: ThemePreference) =>
    ({ auto: a.auto, light: a.light, dark: a.dark, pink: a.pink })[id];
  const palette = (id: ThemeId) => (id === "light" || id === "dark" ? derivePalette(id, colors[id]).palette : THEMES[id].palette);
  const swatch = (id: ThemePreference) => {
    if (id === "auto") return `linear-gradient(135deg, ${palette("light")["bg-0"]} 50%, ${palette("dark")["bg-0"]} 50%)`;
    const p = palette(id);
    return `linear-gradient(135deg, ${p["bg-0"]} 50%, ${p.accent} 50%)`;
  };

  // Picking a mode here takes Nyxs' default picture theme off, as in Settings: it fixes its own mode.
  const choose = (id: ThemePreference) => {
    setCustomTheme(null);
    setPreference(id);
  };
  const pick = (id: ThemePreference) => {
    choose(id);
    options.current.get(id)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const i = THEME_ORDER.indexOf(preference);
    if (e.key === "ArrowDown" || e.key === "ArrowRight") pick(THEME_ORDER[(i + 1) % THEME_ORDER.length]);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") pick(THEME_ORDER[(i - 1 + THEME_ORDER.length) % THEME_ORDER.length]);
    else if (/^[1-9]$/.test(e.key) && THEME_ORDER[Number(e.key) - 1]) pick(THEME_ORDER[Number(e.key) - 1]);
    else return;
    e.preventDefault();
  };

  // Pink and high contrast keep their own palettes: an accent only applies to light and dark.
  const tunable = resolved === "light" || resolved === "dark";
  const mode = (tunable ? resolved : "light") as ThemeMode;
  const presetAccent = (m: ThemeMode) => (PRESETS[m].find((p) => p.id === colors[m].preset) ?? PRESETS[m][0]).accent;
  const currentAccent = colors[mode].accent.toUpperCase();
  const chosen = ACCENTS.find((x) => x[mode].toUpperCase() === currentAccent)?.id ?? "theme";
  const setAccent = (id: string) => {
    for (const m of ["light", "dark"] as const) {
      const x = ACCENTS.find((c) => c.id === id);
      setModeColor(m, "accent", x ? x[m] : presetAccent(m));
    }
  };
  const accentNames: Record<string, string> = {
    theme: t.accentTheme,
    violet: t.accentViolet,
    green: t.accentGreen,
    orange: t.accentOrange,
    pink: t.accentPink,
    graphite: t.accentGraphite,
  };

  return (
    <StepColumn>
      <StepIntro step={2} title={t.styleTitle} subtitle={t.styleSubtitle} />

      <div role="radiogroup" aria-label={tr.settings.generalPage.appearance} onKeyDown={onKeyDown} className="mt-5 flex flex-col gap-0.5">
        {THEME_ORDER.map((id, i) => {
          const on = id === preference;
          return (
            <button
              key={id}
              ref={(el) => {
                if (el) options.current.set(id, el);
                else options.current.delete(id);
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(id)}
              className={cn(
                "flex items-center gap-3 rounded-[6px] border px-3 py-2 text-left text-[13.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                on ? "border-accent bg-bg-100 font-medium text-text-100 shadow-[inset_0_0_0_1px_var(--accent)]" : "border-transparent text-text-200 hover:bg-bg-200",
              )}
            >
              <span className="h-6 w-6 shrink-0 rounded-full border border-text-500/40" style={{ background: swatch(id) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {label(id)}
                {/* Only while "auto" is on: any other theme sets the window's own scheme, and
                    prefers-color-scheme then answers with that instead of the system's. */}
                {id === "auto" && on && (
                  <span className="ml-2 text-[12px] font-normal text-text-400">
                    {t.autoNow.replace("{mode}", THEMES[resolveTheme("auto")].mode === "dark" ? a.modeDark : a.modeLight)}
                  </span>
                )}
              </span>
              {on ? (
                <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden />
              ) : (
                <kbd className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[4px] border border-bg-300 px-1 font-sans text-[11px] text-text-500">{i + 1}</kbd>
              )}
            </button>
          );
        })}
      </div>

      {tunable && (
        <div className="mt-5 flex items-center gap-5">
          <p className="w-28 shrink-0 text-[13px] font-medium text-text-100">{t.accentLabel}</p>
          <div role="radiogroup" aria-label={t.accentLabel} className="flex items-center gap-2.5">
            {["theme", ...ACCENTS.map((x) => x.id)].map((id) => {
              const x = ACCENTS.find((c) => c.id === id);
              const on = chosen === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={accentNames[id]}
                  data-tooltip={accentNames[id]}
                  onClick={() => setAccent(id)}
                  className={cn("h-6 w-6 rounded-full transition-shadow", on && "shadow-[0_0_0_2px_var(--bg-0),0_0_0_4px_var(--text-100)]")}
                  style={{ background: x ? x[mode] : presetAccent(mode) }}
                />
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-5 flex items-center gap-5">
        <p className="w-28 shrink-0 text-[13px] font-medium text-text-100">{t.textSizeLabel}</p>
        <div role="radiogroup" aria-label={t.textSizeLabel} className="inline-flex rounded-[8px] bg-bg-200 p-[3px]">
          {SIZES.map((size) => {
            const on = size === transcriptTextSize;
            return (
              <button
                key={size}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setAppearance({ transcriptTextSize: size })}
                className={cn(
                  "rounded-[6px] px-3.5 py-1.5 text-[13px] transition-colors",
                  on ? "bg-bg-100 font-medium text-text-100 shadow-sm" : "text-text-300 hover:text-text-100",
                )}
              >
                {size === "small" ? sizes.sizeSmall : size === "large" ? sizes.sizeLarge : sizes.sizeMedium}
              </button>
            );
          })}
        </div>
      </div>
    </StepColumn>
  );
}
