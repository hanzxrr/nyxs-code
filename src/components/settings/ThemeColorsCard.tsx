import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import {
  PRESETS,
  applyPreset,
  normalizeHex,
  setModeColor,
  useThemeColors,
  type ThemeColors,
  type ThemeMode,
} from "@/lib/themeColors";
import { SettingSelect } from "./SettingSelect";
import { PaneRow } from "./settingsControls";
import { setCustomPalette, type ActiveCustomTheme } from "@/themes";

/** A color as its swatch and hex. The swatch opens the system color picker; the hex can be
 *  typed, and applies as soon as it is a whole color. */
function ColorField({ value, label, onChange }: { value: string; label: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value.slice(1);
  const commit = (text: string) => {
    const hex = normalizeHex(text);
    if (hex && hex !== value) onChange(hex);
    setDraft(null);
  };
  return (
    <div className="inline-flex h-[27px] items-center gap-2 rounded-[8px] bg-text-100/[0.05] px-2 ring-1 ring-inset ring-text-100/[0.08] focus-within:ring-accent">
      <label className="relative h-4 w-4 shrink-0 cursor-pointer overflow-hidden rounded-[3px] border border-black/15" style={{ background: value }}>
        <input
          type="color"
          aria-label={label}
          value={value.toLowerCase()}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <span className="text-[13px] text-text-400" aria-hidden>#</span>
      <input
        type="text"
        aria-label={`${label} (hex)`}
        spellCheck={false}
        maxLength={7}
        value={shown}
        onChange={(e) => {
          const text = e.target.value.replace(/^#/, "");
          setDraft(text);
          if (/^[0-9a-f]{6}$/i.test(text)) onChange(`#${text.toUpperCase()}`);
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.currentTarget.value);
          else if (e.key === "Escape") setDraft(null);
        }}
        className="w-[4.5rem] bg-transparent font-mono text-[13px] uppercase text-text-100 outline-none"
      />
    </div>
  );
}

/** "Light theme" / "Dark theme" as rows of Appearance's General group: its preset, then its
 *  background, text and accent (indented under it), each editable. Editing a color turns the
 *  preset into "Custom" until the colors match a preset again. */
export function ThemeColorsCard({ mode, custom }: { mode: ThemeMode; custom?: ActiveCustomTheme | null }) {
  const cs = useTranslations().codeSettings;
  const ordinary = useThemeColors()[mode];
  const theme = custom?.palette ?? ordinary;
  const options = [
    ...(custom ? [{ id: custom.id, label: custom.label }] : []),
    ...PRESETS[mode].map((p) => ({ id: p.id, label: p.label })),
    ...(theme.preset === "custom" ? [{ id: "custom", label: cs.themeCustom }] : []),
  ];
  const fields: { key: keyof ThemeColors; label: string }[] = [
    { key: "background", label: cs.themeBackground },
    { key: "foreground", label: cs.themeForeground },
    { key: "accent", label: cs.themeAccent },
  ];
  const title = mode === "light" ? cs.lightThemeTitle : cs.darkThemeTitle;

  return (
    <>
      <PaneRow label={title}>
        {custom && theme.preset !== custom.id && (
          <button type="button" className="h-7 rounded-[6px] px-2 text-[13px] text-text-200 hover:bg-bg-200"
            onClick={() => setCustomPalette(custom.id, null)}>
            {cs.resetThemeColors}
          </button>
        )}
        <SettingSelect<string>
          pane
          ariaLabel={`${title}: ${cs.themePreset}`}
          value={theme.preset}
          options={options}
          onChange={(id) => {
            if (id === "custom") return;
            if (!custom) applyPreset(mode, id);
            else if (id === custom.id) setCustomPalette(custom.id, null);
            else {
              const preset = PRESETS[mode].find((p) => p.id === id);
              if (preset) setCustomPalette(custom.id, preset);
            }
          }}
        />
      </PaneRow>
      {fields.map((f) => (
        <div key={f.key} className="pl-4">
          <PaneRow label={f.label}>
            <ColorField value={theme[f.key]} label={`${title}: ${f.label}`} onChange={(hex) => {
              if (custom) setCustomPalette(custom.id, { [f.key]: hex });
              else setModeColor(mode, f.key, hex);
            }} />
          </PaneRow>
        </div>
      ))}
    </>
  );
}

export default ThemeColorsCard;
