import { type ReactNode } from "react";

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xl font-semibold text-text-100 mb-4">{children}</h2>;
}

/** An on/off switch: 36 × 20 with a 16 px knob, the accent when on. */
export function SettingsToggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-50 disabled:pointer-events-none ${checked ? "bg-accent" : "bg-text-100/20 hover:bg-text-100/25"}`}
    >
      <span
        className={`block size-4 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-4" : ""}`}
      />
    </button>
  );
}

/** A row of choices: 28 px high on a translucent fill, the chosen one raised on a lighter tile.
 *  With an `icon` each choice is a square named for screen readers by its `label`; without one
 *  the label itself is shown (the transcript view). */
export function PaneSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { id: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-7 shrink-0 items-stretch rounded-[8px] bg-text-100/10 p-px">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.icon ? o.label : undefined}
            onClick={() => onChange(o.id)}
            className={`flex h-[26px] items-center justify-center rounded-[7px] text-text-100 transition-colors ${o.icon ? "w-[26px]" : "px-2 text-[13px]"} ${on ? "bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.05)] dark:bg-bg-300" : "hover:bg-text-100/[0.06]"}`}
          >
            {o.icon ?? o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SettingRow({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  if (!desc) {
    return (
      <div data-setting-row className="flex items-center justify-between gap-4 py-3.5">
        <p data-setting-label className="min-w-0 flex-1 text-sm font-medium text-text-100">{title}</p>
        {children && <div className="shrink-0">{children}</div>}
      </div>
    );
  }
  return (
    <div data-setting-row className="py-3.5">
      <p data-setting-label className="text-sm font-medium text-text-100">{title}</p>
      <div className="flex items-start justify-between gap-4 mt-0.5">
        <p className="text-[12px] text-text-400 min-w-0 flex-1">{desc}</p>
        {children && <div className="shrink-0 flex items-center h-4">{children}</div>}
      </div>
    </div>
  );
}

/** A settings row whose control (a dropdown) sits beside the title and description, centered on both. */
export function SelectRow({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div data-setting-row className="flex items-center justify-between gap-6 py-3.5">
      <div className="min-w-0 flex-1">
        <p data-setting-label className="text-sm font-medium text-text-100">{title}</p>
        <p className="text-[12px] text-text-400 mt-0.5">{desc}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function SettingGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 data-setting-label className="text-base font-semibold text-text-100 mb-1">{title}</h3>
      <div className="divide-y divide-bg-300 border-t border-bg-300">{children}</div>
    </section>
  );
}

export function DisabledToggle() {
  return (
    <div className="relative w-10 h-6 shrink-0 rounded-full bg-bg-300 opacity-50" aria-hidden>
      <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white/70" />
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-bg-200 border border-bg-300">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={`px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors ${active ? "bg-bg-0 text-text-100 shadow-sm" : "text-text-400 hover:text-text-200"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* The settings pane's own look: a group's 15 px heading over rows split by faint lines, each row
   a 14 px label (and description) with its control on the right, 27 px controls with an 8 px
   radius on a translucent fill, so they read the same over the light and the dark theme.
   Rows and headings carry `data-setting-row` / `data-setting-label`: the search box finds a
   row by its title through them (revealSettingRow.ts). */

/** A group of rows under its heading, with an optional control at the heading's right. */
export function PaneGroup({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-8 last:mb-0">
      {(title || action) && (
        <div data-setting-row className="flex items-start justify-between gap-6">
          {title && <h3 data-setting-label className="flex items-center gap-2 text-[15px] leading-5 font-[580] text-text-100">{title}</h3>}
          {action}
        </div>
      )}
      <div className={`${title || action ? "mt-1" : ""} divide-y divide-text-100/[0.07]`}>{children}</div>
    </section>
  );
}

/** One row: its label (and description) on the left, its control on the right. A `sub` row
 *  belongs to the row above it: indented, closer to it, and with no line between them (wrap the
 *  pair in a `<div>` so the group's dividers treat them as one). */
export function PaneRow({ label, desc, children, sub = false }: { label: ReactNode; desc?: ReactNode; children?: ReactNode; sub?: boolean }) {
  return (
    <div data-setting-row className={`flex items-center justify-between gap-6 ${sub ? "pl-3 pb-3" : "py-3"}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div data-setting-label className="flex items-center gap-2 text-[14px] leading-5 text-text-100">{label}</div>
        {desc && <div className="text-[14px] leading-5 text-text-300">{desc}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** A small grey tag beside a label or heading ("Local only"). */
export function PaneBadge({ children }: { children: ReactNode }) {
  return <span className="shrink-0 rounded-[4px] bg-text-100/[0.06] px-1 py-px text-[11px] font-normal leading-4 text-text-300">{children}</span>;
}

/** A small pane button. `icon` makes it a 27 px square holding only its icon. */
export const paneButtonClass =
  "inline-flex h-[27px] shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-[9px] text-[14px] font-[450] whitespace-nowrap text-text-100 bg-text-100/[0.05] hover:bg-text-100/10 disabled:opacity-50 disabled:pointer-events-none transition-colors";
export const paneIconButtonClass =
  "inline-flex size-[27px] shrink-0 items-center justify-center rounded-[8px] text-text-100 hover:bg-text-100/[0.07] transition-colors";

/** A pane text field. */
export const paneFieldClass =
  "h-[27px] w-[183px] rounded-[8px] px-2 text-[14px] text-text-100 bg-text-100/[0.05] ring-1 ring-inset ring-text-100/[0.08] placeholder:text-text-400 outline-none hover:ring-text-100/15 focus:ring-accent transition-shadow";
