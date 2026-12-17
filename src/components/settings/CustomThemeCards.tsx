import { Ban, Check } from "lucide-react";
import type { ReactNode } from "react";
import { CUSTOM_THEMES, setCustomTheme, useCustomTheme, type CustomThemeId } from "@/themes";

/** One choice: a picture (or the "none" tile) with its name under it, as the theme cards. */
function Card({ selected, label, onPick, children }: { selected: boolean; label: string; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onPick} className="group min-w-0 text-left outline-none">
      <div
        className={`relative h-24 overflow-hidden rounded-[8px] border transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)] ${
          selected ? "border-2" : "border-bg-300 group-hover:border-text-500"
        }`}
        style={selected ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent)" } : undefined}
      >
        {children}
        {selected && (
          <span className="absolute bottom-[7px] right-[7px] flex h-5 w-5 items-center justify-center rounded-full text-white" style={{ background: "var(--accent)" }}>
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
        )}
      </div>
      <div className={`mt-2 truncate text-[13px] ${selected ? "font-medium text-text-100" : "text-text-200"}`}>{label}</div>
    </button>
  );
}

/** Settings › Appearance: Nyxs' own themes, each shown by its picture; picking one applies it at once. */
export function CustomThemeCards({ ariaLabel, noneLabel }: { ariaLabel: string; noneLabel: string }) {
  const current = useCustomTheme();
  const pick = (id: CustomThemeId | null) => setCustomTheme(id);
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="grid grid-cols-3 gap-3 pb-4">
      <Card selected={!current} label={noneLabel} onPick={() => pick(null)}>
        <div aria-hidden className="absolute inset-0 flex items-center justify-center bg-text-100/[0.04] text-text-400">
          <Ban className="h-6 w-6" strokeWidth={1.5} />
        </div>
      </Card>
      {CUSTOM_THEMES.map((t) => (
        <Card key={t.id} selected={current?.id === t.id} label={t.label} onPick={() => pick(t.id)}>
          <img src={t.thumb} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        </Card>
      ))}
    </div>
  );
}
