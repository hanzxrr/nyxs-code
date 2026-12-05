import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { iconsForSearch, PICKER_ICONS, PROJECT_COLOR_IDS, PROJECT_COLORS, projectLook, type ProjectColorId, type ProjectIconId } from "@/lib/projects/projectLook";
import { NoColorIcon, PROJECT_ICON_COMPONENTS, ProjectBadge } from "./ProjectIcon";

export type ProjectLook = { icon?: ProjectIconId; color?: ProjectColorId };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The project's icon as a button inside its name field; it opens Claude's icon picker: a
 *  search, the icons (their names on hover), the colours (none first) and "Reset icon and
 *  colour". There is no "suggest": while nothing was picked, the dialog dresses the project
 *  from its name as it is typed (projectAppearanceFromName). */
export function ProjectLookPicker({ value, onChange, onReset, size = 28 }: { value: ProjectLook; onChange: (look: ProjectLook) => void; onReset?: () => void; size?: number }) {
  const t = useTranslations().projects;
  const tl = t.look;
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [query, setQuery] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const look = projectLook(value);
  const open = at !== null;

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setAt(null);
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  // The picked icon in view when the picker opens.
  useEffect(() => {
    if (open) panelRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const q = query.trim();
  const shown = (() => {
    if (!q) return PICKER_ICONS;
    const folded = fold(q);
    const compact = /[\p{Sm}\p{Sc}\p{So}#]/u.test(q) ? "" : folded.replace(/[^\p{L}\p{N}]/gu, "");
    const named = new Set(PICKER_ICONS.filter((id) => (compact && id.toLowerCase().includes(compact)) || fold(t.icons[id]).includes(folded)));
    const byWord = iconsForSearch(compact);
    return [...PICKER_ICONS.filter((id) => named.has(id)), ...PICKER_ICONS.filter((id) => byWord.has(id) && !named.has(id))];
  })();

  const close = () => {
    setAt(null);
    setQuery("");
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={tl.customize}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          if (open) return close();
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ top: r.bottom + 6, left: r.left });
        }}
        className="flex rounded-[6px] hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ProjectBadge project={value} size={size} />
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={tl.customize}
            // Escape closes the picker only, not the dialog it opened from.
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              close();
            }}
            className="fixed z-[80] flex w-72 flex-col gap-2 rounded-[8px] border border-bg-300 bg-bg-100 px-3 pt-3 shadow-2xl"
            style={{ top: at.top, left: Math.min(at.left, window.innerWidth - 296) }}
          >
            <div className="flex h-8 items-center gap-2 rounded-[6px] border border-bg-300 bg-bg-0 px-2 focus-within:border-accent">
              <Search className="h-4 w-4 shrink-0 text-text-400" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.iconSearch}
                aria-label={t.iconSearch}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-text-100 placeholder:text-text-400 outline-none"
              />
            </div>
            <div role="listbox" aria-label={tl.iconLabel} className="grid max-h-[248px] grid-cols-8 gap-0.5 overflow-y-auto custom-scrollbar pr-0.5">
              {shown.map((id) => {
                const Icon = PROJECT_ICON_COMPONENTS[id];
                const selected = look.icon === id;
                const color = look.color ? PROJECT_COLORS[look.color] : undefined;
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={t.icons[id]}
                    data-tooltip={t.icons[id]}
                    data-project-icon={id}
                    onClick={() => onChange({ ...value, icon: id })}
                    className={cn(
                      "flex aspect-square items-center justify-center rounded-[6px] transition-colors",
                      selected ? (color ? "" : "bg-bg-200 text-text-100") : color ? "hover:bg-bg-200" : "text-text-300 hover:bg-bg-200 hover:text-text-100",
                    )}
                    style={color ? { color, backgroundColor: selected ? `color-mix(in srgb, ${color} 16%, transparent)` : undefined } : undefined}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                );
              })}
            </div>
            <div aria-hidden className="-mx-3 h-px bg-bg-300" />
            <div role="radiogroup" aria-label={tl.colorLabel} className="flex items-center justify-between px-0.5">
              <button
                type="button"
                role="radio"
                aria-checked={!look.color}
                aria-label={tl.reset}
                onClick={() => onChange({ ...value, color: undefined })}
                className={cn("flex h-6 w-6 items-center justify-center rounded-full border border-bg-300 text-text-400", !look.color && "ring-2 ring-accent ring-offset-1 ring-offset-bg-100")}
              >
                <NoColorIcon className="h-3.5 w-3.5" />
              </button>
              {PROJECT_COLOR_IDS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={look.color === c}
                  aria-label={t.colors[c]}
                  data-tooltip={t.colors[c]}
                  onClick={() => onChange({ ...value, color: c })}
                  className={cn("h-6 w-6 rounded-full", look.color === c && "ring-2 ring-offset-1 ring-offset-bg-100")}
                  style={{ backgroundColor: PROJECT_COLORS[c], ["--tw-ring-color" as string]: PROJECT_COLORS[c] }}
                />
              ))}
            </div>
            <div className="-mx-3 flex border-t border-bg-300 p-1">
              <button
                type="button"
                onClick={() => {
                  (onReset ?? (() => onChange({})))();
                  close();
                }}
                className="flex h-8 w-full items-center justify-center gap-2 rounded-[6px] text-[13px] text-text-200 hover:bg-bg-200 hover:text-text-100"
              >
                <NoColorIcon className="h-4 w-4" />
                {t.resetLook}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
