import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "@/lib/i18n";
import { ALL_FONTS, DesignFonts } from "@/lib/artifacts/design/designColors";
import { ColorPopover } from "./ColorPopover";
import { ChevronDown, EyeDropper, Plus, RotateCcw } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import { parseColor, withAlpha } from "@/lib/artifacts/design/colors";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../../CascadeMenu";

// The inspector's building blocks, as Claude's: sections with a title and a "+" for the rows they
// hide, rows of a label (76 px) and a value, number fields whose label scrubs, segmented choices,
// color fields with their alpha.

export function Section({
  title,
  children,
  actions,
  collapsible,
  defaultOpen = true,
  addLabel,
  addItems,
  onAdd,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  addLabel?: string;
  /** The rows the "+" adds; one with a reason is shown disabled, the reason as its tooltip. */
  addItems?: { id: string; label: string; disabled?: string }[];
  onAdd?: (id: string) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  return (
    <section className="border-t border-bg-300 px-3 py-2.5 first:border-t-0">
      <div className="flex h-6 items-center gap-1">
        {collapsible ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-1 text-left text-[12px] font-medium text-text-100">
            <ChevronDown className={cn("h-3 w-3 shrink-0 text-text-400 transition-transform", !open && "-rotate-90")} />
            {title}
          </button>
        ) : (
          <h3 className="min-w-0 flex-1 truncate text-[12px] font-medium text-text-100">{title}</h3>
        )}
        {actions}
        {addItems && addItems.length > 0 && onAdd && (
          <button
            type="button"
            data-menu-trigger
            aria-label={addLabel}
            data-tooltip={addLabel}
            onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "end" })}
            className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-300 hover:bg-bg-200 hover:text-text-100"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {(!collapsible || open) && children && <div className="mt-1.5 flex flex-col gap-1">{children}</div>}
      {menu && addItems && onAdd && (
        <CascadeMenu anchor={menu} width={200} onClose={() => setMenu(null)}>
          {addItems.map((a) => (
            <div key={a.id} data-tooltip={a.disabled}>
              <MenuItem label={a.label} disabled={!!a.disabled} onSelect={() => onAdd(a.id)} />
            </div>
          ))}
        </CascadeMenu>
      )}
    </section>
  );
}

/** A row's number field, scrubbed by dragging the row's label (Claude's scrub). */
interface Scrubber {
  value: () => number;
  set: (v: number) => void;
  step: number;
}
const ScrubCtx = createContext<{ current: Scrubber | null } | null>(null);

/** What a row sets, for its right-click menu: its declarations and how to change or unset them. */
export interface RowCss {
  decl: [string, string][];
  /** Writes the row's one property as typed text ("Edit as text"). */
  set?: (value: string) => void;
  unset: () => void;
  /** A long-tail row, which goes away when removed. */
  removable?: boolean;
}

export function Row({ label, children, onReset, resetLabel, title, css }: { label: string; children: ReactNode; onReset?: () => void; resetLabel?: string; title?: string; css?: RowCss }) {
  const scrubberRef = useRef<Scrubber | null>(null);
  const drag = useRef<{ x: number; v: number } | null>(null);
  const t = useTranslations().design as unknown as Record<string, string>;
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [asText, setAsText] = useState(false);
  return (
    <div
      className="group/row grid min-h-8 grid-cols-[76px_minmax(0,1fr)] items-center gap-2"
      data-tooltip={title}
      onContextMenu={(e) => {
        // Claude's row menu: unset, edit as text, copy the declaration, remove a long-tail row.
        if (!css || (e.target as Element).closest("input, textarea")) return;
        e.preventDefault();
        setMenu({ rect: new DOMRect(e.clientX, e.clientY, 0, 0), align: "start" });
      }}
    >
      <span
        className="truncate text-[12px] text-text-300 select-none group-has-[[data-num]]/row:cursor-ew-resize"
        data-scrub-label
        onPointerDown={(e) => {
          const s = scrubberRef.current;
          if (!s || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, v: s.value() };
        }}
        onPointerMove={(e) => {
          const s = scrubberRef.current;
          if (!s || !drag.current) return;
          const by = e.shiftKey ? s.step * 10 : e.altKey ? Math.min(0.1, s.step) : s.step;
          s.set(drag.current.v + Math.round((e.clientX - drag.current.x) / 2) * by);
        }}
        onPointerUp={() => (drag.current = null)}
      >
        {label}
      </span>
      <div className="flex min-w-0 items-center gap-1">
        {asText && css?.set ? (
          <TextInput
            label={label}
            value={css.decl[0]?.[1] ?? ""}
            mono
            onCommit={(v) => {
              setAsText(false);
              if (v.trim()) css.set?.(v.trim());
              else css.unset();
            }}
          />
        ) : (
          <ScrubCtx.Provider value={scrubberRef}>{children}</ScrubCtx.Provider>
        )}
        {onReset && (
          <button type="button" aria-label={resetLabel} data-tooltip={resetLabel} onClick={onReset} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 opacity-0 hover:bg-bg-200 hover:text-text-100 group-hover/row:opacity-100">
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </div>
      {menu && css && (
        <CascadeMenu anchor={menu} width={200} onClose={() => setMenu(null)} label={t.rowActions.replace("{name}", label)}>
          <MenuItem
            label={t.unsetProperty}
            onSelect={() => {
              setMenu(null);
              css.unset();
            }}
          />
          <MenuItem
            label={t.editAsText}
            disabled={!css.set || css.decl.length !== 1}
            onSelect={() => {
              setMenu(null);
              setAsText(true);
            }}
          />
          <MenuItem
            label={t.copyDeclaration}
            onSelect={() => {
              setMenu(null);
              void navigator.clipboard.writeText(css.decl.map(([p, v]) => `${p}: ${v};`).join("\n"));
            }}
          />
          {css.removable && (
            <>
              <div className="my-1 h-px bg-bg-300" />
              <MenuItem
                label={t.removeRow}
                danger
                onSelect={() => {
                  setMenu(null);
                  css.unset();
                }}
              />
            </>
          )}
        </CascadeMenu>
      )}
    </div>
  );
}

export const INPUT = "h-7 min-w-0 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none focus:border-accent disabled:opacity-50";

/** A number with its unit; ↑/↓ step (Shift ×10, Alt fine), dragging the prefix scrubs, empty
 *  clears it. */
export function NumInput({
  value,
  placeholder,
  unit,
  min = -Infinity,
  max = Infinity,
  step = 1,
  prefix,
  disabled,
  label,
  onChange,
  onClear,
}: {
  value: number | null;
  placeholder?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  prefix?: ReactNode;
  disabled?: boolean;
  label: string;
  onChange: (v: number) => void;
  onClear?: () => void;
}) {
  const [text, setText] = useState(value === null ? "" : String(round(value)));
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : value === null ? "" : String(round(value));
  const commit = (raw: string) => {
    if (raw.trim() === "") {
      onClear?.();
      return;
    }
    const n = Number(raw.replace(/[a-z%]+$/i, ""));
    if (!Number.isFinite(n)) return;
    onChange(clamp(n, min, max));
  };
  const scrub = useRef<{ x: number; v: number } | null>(null);
  const rowScrubRef = useContext(ScrubCtx);
  const live = useRef({ value, onChange, min, max });
  useLayoutEffect(() => {
    live.current = { value, onChange, min, max };
  });
  useLayoutEffect(() => {
    if (!rowScrubRef || rowScrubRef.current || disabled) return;
    const me: Scrubber = {
      value: () => live.current.value ?? 0,
      set: (v) => live.current.onChange(clamp(round(v), live.current.min, live.current.max)),
      step,
    };
    rowScrubRef.current = me;
    return () => {
      if (rowScrubRef.current === me) rowScrubRef.current = null;
    };
  }, [rowScrubRef, step, disabled]);
  return (
    <div className={cn("relative flex min-w-0 flex-1 items-center", disabled && "opacity-50")}>
      {prefix && (
        <span
          className="absolute left-1.5 cursor-ew-resize select-none text-[11px] text-text-400"
          onPointerDown={(e) => {
            if (disabled) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub.current = { x: e.clientX, v: value ?? 0 };
          }}
          onPointerMove={(e) => {
            if (!scrub.current) return;
            onChange(clamp(round(scrub.current.v + Math.round((e.clientX - scrub.current.x) / 2) * step), min, max));
          }}
          onPointerUp={() => (scrub.current = null)}
        >
          {prefix}
        </span>
      )}
      <input
        data-num
        aria-label={label}
        disabled={disabled}
        value={shown}
        placeholder={placeholder}
        onFocus={(e) => {
          setText(value === null ? "" : String(round(value)));
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          commit(text);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(value === null ? "" : String(round(value)));
            (e.currentTarget as HTMLInputElement).blur();
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            // As Claude's: Shift steps ten times, Alt by a fine step of its own (0.1, or the step
            // when that is smaller), not a tenth of the step (0.05 × 0.05 rounded to nothing).
            const by = e.shiftKey ? step * 10 : e.altKey ? Math.min(0.1, step) : step;
            const next = clamp(round((Number(text) || value || 0) + (e.key === "ArrowUp" ? by : -by)), min, max);
            setText(String(next));
            onChange(next);
          }
        }}
        className={cn(INPUT, prefix ? "pl-5" : "", unit ? "pr-7" : "")}
      />
      {unit && <span className="pointer-events-none absolute right-2 text-[11px] text-text-400">{unit}</span>}
    </div>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function TextInput({ value, placeholder, label, onCommit, mono }: { value: string; placeholder?: string; label: string; onCommit: (v: string) => void; mono?: boolean }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  return (
    <input
      aria-label={label}
      value={focused ? text : value}
      placeholder={placeholder}
      onFocus={() => {
        setText(value);
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        if (text !== value) onCommit(text);
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(value);
          setFocused(false);
        }
      }}
      className={cn(INPUT, mono && "font-mono")}
    />
  );
}

/** A row of choices, one on (icons or short words). */
export function Segmented<T extends string>({ value, options, onChange, label, disabled }: { value: T | null; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex min-w-0 flex-1 gap-0.5 rounded-[6px] bg-bg-200 p-0.5", disabled && "pointer-events-none opacity-50")}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.label}
          data-tooltip={o.icon ? o.label : undefined}
          onClick={() => onChange(o.value)}
          className={cn("flex h-6 min-w-0 flex-1 items-center justify-center rounded-[5px] px-1 text-[12px]", value === o.value ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}
        >
          {o.icon ?? <span className="truncate">{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

/** A dropdown of a few values (Position, Layout, Fit…), as a menu. */
export function Choice<T extends string>({ value, options, onChange, label, disabled }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <button
        type="button"
        data-menu-trigger
        disabled={disabled}
        aria-label={label}
        onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "start" })}
        className={cn(INPUT, "flex items-center justify-between text-left")}
      >
        <span className="truncate">{current?.label ?? value ?? "—"}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />
      </button>
      {menu && (
        <CascadeMenu anchor={menu} width={Math.max(160, menu && "rect" in menu ? menu.rect.width : 160)} onClose={() => setMenu(null)}>
          {options.map((o) => (
            <MenuItem key={o.value} label={o.label} checked={o.value === value} onSelect={() => onChange(o.value)} />
          ))}
        </CascadeMenu>
      )}
    </>
  );
}

/** A color: its swatch opens the picker; the hex and the alpha are typed beside it. */
type EyeDropperLike = { open: () => Promise<{ sRGBHex: string }> };

export function ColorField({ value, label, onChange, onClear, none }: { value: string | null; label: string; onChange: (css: string) => void; onClear?: () => void; none?: string }) {
  const parsed = value ? parseColor(value) : null;
  const empty = !parsed || parsed.alpha === 0;
  const [typed, setHex] = useState("");
  const [focused, setFocused] = useState(false);
  const hex = focused ? typed : (parsed?.hex ?? "");
  const [picker, setPicker] = useState<MenuAnchor | null>(null);
  const alpha = parsed && parsed.alpha > 0 ? parsed.alpha : 1;
  const dropper = typeof window !== "undefined" && "EyeDropper" in window ? (window as unknown as { EyeDropper: new () => EyeDropperLike }).EyeDropper : null;
  const t = useTranslations().design as unknown as Record<string, string>;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <button
        type="button"
        data-menu-trigger
        aria-label={label}
        aria-expanded={!!picker}
        onClick={(e) => setPicker(picker ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "start" })}
        className={cn("relative h-6 w-6 shrink-0 overflow-hidden rounded-[5px] ring-1 ring-black/15", empty && "bg-[repeating-conic-gradient(#ccc_0_25%,#fff_0_50%)] bg-[length:8px_8px]")}
      >
        {!empty && <span className="absolute inset-0" style={{ background: value ?? undefined }} />}
      </button>
      {picker && (
        <CascadeMenu anchor={picker} width={248} onClose={() => setPicker(null)} label={label}>
          <ColorPopover
            value={value}
            onChange={onChange}
            onClear={
              onClear &&
              (() => {
                onClear();
                setPicker(null);
              })
            }
            none={none}
          />
        </CascadeMenu>
      )}
      <input
        aria-label={label}
        value={empty && !focused ? (none ?? "") : hex.replace(/^#/, "").toUpperCase()}
        placeholder={none}
        onFocus={() => {
          setHex(parsed?.hex ?? "");
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          const h = hex.startsWith("#") ? hex : `#${hex}`;
          if (/^#[0-9a-f]{6}$/i.test(h) && h.toLowerCase() !== parsed?.hex) onChange(withAlpha(h.toLowerCase(), parsed && parsed.alpha > 0 ? parsed.alpha : 1));
        }}
        onChange={(e) => setHex(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
        }}
        className={cn(INPUT, "font-mono uppercase")}
      />
      {!empty && (
        <div className="w-14 shrink-0">
          <NumInput label={t.opacity} value={Math.round(alpha * 100)} min={0} max={100} unit="%" onChange={(v) => onChange(withAlpha(parsed?.hex ?? "#000000", v / 100))} />
        </div>
      )}
      {dropper && (
        <button
          type="button"
          aria-label={t.pickColorFromScreen}
          data-tooltip={t.pickColorFromScreen}
          onClick={() =>
            void new dropper()
              .open()
              .then((r) => onChange(withAlpha(r.sRGBHex.toLowerCase(), alpha)))
              .catch(() => {})
          }
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100"
        >
          <EyeDropper className="h-3.5 w-3.5" />
        </button>
      )}
      {onClear && !empty && (
        <button type="button" aria-label={none} data-tooltip={none} onClick={onClear} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
          <span className="block h-px w-3 bg-current" />
        </button>
      )}
    </div>
  );
}

/** An on/off switch. */
export function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-bg-300")}>
      <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-all", on ? "left-3.5" : "left-0.5")} />
    </button>
  );
}

/** An opacity slider, 0–100 %. */
export function Slider({ value, label, onChange }: { value: number; label: string; onChange: (v: number) => void }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <input type="range" min={0} max={100} value={Math.round(value * 100)} aria-label={label} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => onChange(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-[#2a78d6]" />
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-text-300">{Math.round(value * 100)}%</span>
    </div>
  );
}

export function EmptyHint({ title, hint }: { title?: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-10 text-center" data-testid="dc-panel-empty">
      {title && <p className="text-[12.5px] text-text-200">{title}</p>}
      <p className="text-[11.5px] text-text-400 opacity-75">{hint}</p>
    </div>
  );
}

/** A font, as Claude's picker: search, the design's own fonts first, then all of them, each shown
 *  in itself. */
export function FontField({ value, label, onPick }: { value: string; label: string; onPick: (family: string) => void }) {
  const t = useTranslations().design as unknown as Record<string, string>;
  const used = useContext(DesignFonts);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const match = (f: string) => !q || f.toLowerCase().includes(q);
  const mine = used.filter(match);
  const rest = ALL_FONTS.filter((f) => !used.includes(f) && match(f));
  const row = (f: string) => (
    <MenuItem
      key={f}
      label={<span style={{ fontFamily: `"${f}", system-ui` }}>{f}</span>}
      checked={f.toLowerCase() === value.toLowerCase()}
      onSelect={() => {
        onPick(f);
        setMenu(null);
      }}
    />
  );
  return (
    <>
      <button
        type="button"
        data-menu-trigger
        aria-label={label}
        onClick={(e) => {
          setQuery("");
          setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "start" });
        }}
        className={cn(INPUT, "flex items-center justify-between text-left")}
      >
        <span className="truncate" style={{ fontFamily: `"${value}", system-ui` }}>{value}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />
      </button>
      {menu && (
        <CascadeMenu anchor={menu} width={240} onClose={() => setMenu(null)} label={label}>
          <input
            autoFocus
            value={query}
            placeholder={t.searchFonts}
            aria-label={t.searchFonts}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && (mine[0] ?? rest[0])) {
                onPick(mine[0] ?? rest[0]);
                setMenu(null);
              }
              if (e.key === "Escape") setMenu(null);
            }}
            className="mb-1 h-7 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none focus:border-accent"
          />
          <div className="max-h-72 overflow-y-auto custom-scrollbar">
            {mine.length > 0 && <p className="px-2 pb-0.5 pt-1 text-[11px] text-text-400">{t.inThisDesign}</p>}
            {mine.map(row)}
            {rest.length > 0 && <p className="px-2 pb-0.5 pt-1.5 text-[11px] text-text-400">{t.allFonts}</p>}
            {rest.map(row)}
            {!mine.length && !rest.length && <p className="px-2 py-2 text-[12px] text-text-400">{t.noFontMatches}</p>}
          </div>
        </CascadeMenu>
      )}
    </>
  );
}
