import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { cn } from "@/lib/utils";

// A menu that opens submenus to its side, as the Artifacts page's menus do (Filter › Type,
// Move to › Folder › search). It floats in a portal over the page (nyxs-menus), so a card's or the
// sidebar's edges never clip it.

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

/** Where the menu opens: under a button's box, or at a point (a right click). */
export type MenuAnchor = { rect: DOMRect; align?: "start" | "end" } | { point: { x: number; y: number } };

const PANEL = "pointer-events-auto fixed rounded-[8px] border border-bg-300 bg-bg-100 p-1.5 shadow-2xl";
const ROW = "w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[6px] text-left text-[13px] whitespace-nowrap transition-colors";

interface PanelCtx {
  sub: string | null;
  openSub: (id: string | null) => void;
  close: () => void;
}

const Ctx = createContext<PanelCtx>({ sub: null, openSub: () => {}, close: () => {} });
/** The menu's layer: submenus go straight in it, never inside their parent panel, whose theme
 *  glass (a backdrop filter on `data-mod-menu`) would make it the box they're placed in. */
const LayerCtx = createContext<HTMLElement | null>(null);

/** The whole menu: its first panel at `anchor`, its submenus beside it. */
export function CascadeMenu({
  anchor,
  width = 240,
  onClose,
  onKey,
  label,
  children,
}: {
  anchor: MenuAnchor;
  width?: number;
  onClose: () => void;
  /** Keys pressed while it's open, besides Escape (a row menu's letters). */
  onKey?: (e: KeyboardEvent) => void;
  label?: string;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  // A state setter as the ref: it stays the same across renders. A new callback each render made
  // React call the old one with null, and a menu redrawn while open (the design editor's) lost
  // its layer, so its submenus never showed.
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const onKeyRef = useRef(onKey);
  useLayoutEffect(() => {
    rootRef.current = layer;
    onCloseRef.current = onClose;
    onKeyRef.current = onKey;
  });

  useEffect(() => {
    const down = (e: MouseEvent) => {
      const target = e.target as Element | null;
      // The button that opened it toggles it itself.
      if (target?.closest?.("[data-menu-trigger]")) return;
      if (!rootRef.current?.contains(target)) onCloseRef.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Esc closes the menu and nothing else: the focus may still be on what opened it (the
        // design editor would drop its selection), so it's taken before it gets there.
        e.stopPropagation();
        return onCloseRef.current();
      }
      onKeyRef.current?.(e);
    };
    const escape = (e: KeyboardEvent) => e.key === "Escape" && key(e);
    const rest = (e: KeyboardEvent) => e.key !== "Escape" && key(e);
    // Leaving the window closes it; the focus going into one of the app's frames (an artboard)
    // blurs the window too, and isn't leaving.
    const away = () => {
      if (document.activeElement?.tagName === "IFRAME") return;
      onCloseRef.current();
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("keydown", rest);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("keydown", rest);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, []);

  let left: number;
  let top: number;
  if ("point" in anchor) {
    left = anchor.point.x;
    top = anchor.point.y;
  } else {
    left = anchor.align === "start" ? anchor.rect.left : anchor.rect.right - width;
    top = anchor.rect.bottom + 4;
  }

  return createPortal(
    <div
      ref={setLayer}
      className="fixed inset-0 z-[200] pointer-events-none"
      // Esc closes the menu only: React carries the key through the portal to the page behind it
      // (the design editor would drop its selection).
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
    >
      <LayerCtx.Provider value={layer}>
        <Panel left={left} top={top} width={width} label={label} onClose={onClose} flipFrom={"rect" in anchor ? anchor.rect.top - 4 : undefined}>
          {children}
        </Panel>
      </LayerCtx.Provider>
    </div>,
    document.body,
  );
}

/** One panel, kept inside the window: moved left or up (or above its button) when it would
 *  spill out. */
function Panel({
  left,
  top,
  width,
  label,
  onClose,
  flipFrom,
  onBack,
  children,
}: {
  left: number;
  top: number;
  width: number;
  label?: string;
  onClose: () => void;
  /** Where its bottom goes when it opens upward instead (above its button). */
  flipFrom?: number;
  /** A submenu: ← goes back to the row that opened it. */
  onBack?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The keyboard reaches its items: the chosen one (or the first) takes the
  // focus when it opens, unless it holds a field that has it.
  useEffect(() => {
    const el = ref.current;
    if (!el || el.contains(document.activeElement) || el.querySelector("input, textarea")) return;
    const target = el.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]:not([disabled])') ?? el.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])');
    target?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at < 0 ? items.length - 1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "ArrowRight" && at >= 0 && items[at].getAttribute("aria-haspopup")) items[at].click();
    else if (e.key === "ArrowLeft" && onBack) onBack();
    else return;
    // The canvas under a menu (its keys move the selection) never sees these.
    e.preventDefault();
    e.stopPropagation();
  };
  const [sub, setSub] = useState<string | null>(null);
  const [pos, setPos] = useState({ left, top });
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const maxTop = window.innerHeight - h - 8;
    let y = top;
    if (y > maxTop) y = flipFrom !== undefined && flipFrom - h > 8 ? flipFrom - h : Math.max(8, maxTop);
    setPos({ left: Math.max(8, Math.min(left, window.innerWidth - width - 8)), top: y });
  }, [left, top, width, flipFrom]);
  return (
    <Ctx.Provider value={{ sub, openSub: setSub, close: onClose }}>
      <div ref={ref} data-mod-menu role="menu" aria-label={label} className={PANEL} style={{ left: pos.left, top: pos.top, width }} onKeyDown={onKeyDown}>
        {children}
      </div>
    </Ctx.Provider>
  );
}

export function MenuItem({
  icon: IconCmp,
  iconClass,
  label,
  hint,
  danger,
  checked,
  current,
  check,
  disabled,
  reason,
  keepOpen,
  onSelect,
  children,
}: {
  icon?: Icon;
  /** The icon's color, instead of the muted one (a kind's own color). */
  iconClass?: string;
  label: ReactNode;
  /** On the right: a letter shortcut, a count. */
  hint?: ReactNode;
  danger?: boolean;
  /** A pick in a list: a check on the right when chosen. */
  checked?: boolean;
  /** The row of where the user is now (the screen shown), for screen readers. */
  current?: boolean;
  /** A box on the left (a multiple choice) instead of the check on the right. */
  check?: "box";
  disabled?: boolean;
  /** Why it's disabled, shown on hover (and read out with it). */
  reason?: string;
  /** Stays open after the pick (a multiple choice). */
  keepOpen?: boolean;
  onSelect: () => void;
  /** A second line under the label. */
  children?: ReactNode;
}) {
  const ctx = useContext(Ctx);
  const button = (
    <button
      type="button"
      role={checked !== undefined ? (check === "box" ? "menuitemcheckbox" : "menuitemradio") : "menuitem"}
      aria-checked={checked}
      aria-current={current || undefined}
      disabled={disabled}
      onMouseEnter={() => ctx.openSub(null)}
      onClick={() => {
        onSelect();
        if (!keepOpen) ctx.close();
      }}
      className={cn(
        ROW,
        danger ? "text-red-400 hover:bg-red-500/10" : "text-text-200 enabled:hover:bg-bg-200 enabled:hover:text-text-100",
        disabled && "opacity-50",
      )}
    >
      {check === "box" && (
        <span className={cn("flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border", checked ? "border-accent bg-accent text-white" : "border-text-500")}>
          {checked && <Check className="h-3 w-3" strokeWidth={3} />}
        </span>
      )}
      {IconCmp && <IconCmp className={cn("h-4 w-4 shrink-0", danger ? "text-red-400" : iconClass ?? "text-text-400")} strokeWidth={1.75} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {children && <span className="block whitespace-normal text-[12px] text-text-400">{children}</span>}
      </span>
      {hint !== undefined && <span className="shrink-0 text-[12px] tabular-nums text-text-500">{hint}</span>}
      {checked && check !== "box" && <Check className="h-4 w-4 shrink-0 text-accent" />}
      {disabled && reason && <span className="sr-only">. {reason}</span>}
    </button>
  );
  // A disabled button gets no pointer events: the row around it shows the reason.
  return disabled && reason ? (
    <span className="block [&>button]:pointer-events-none" data-tooltip={reason} data-tooltip-side="right">
      {button}
    </span>
  ) : (
    button
  );
}

/** A row that opens a submenu on hover or click, with its current value on the right. */
export function MenuSub({
  id,
  icon: IconCmp,
  label,
  value,
  changed,
  width = 220,
  children,
}: {
  id: string;
  icon?: Icon;
  label: ReactNode;
  value?: ReactNode;
  /** The value differs from the default: shown in the accent color. */
  changed?: boolean;
  width?: number;
  children: ReactNode;
}) {
  const ctx = useContext(Ctx);
  const layer = useContext(LayerCtx);
  const ref = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const open = ctx.sub === id;
  const show = () => {
    setRect(ref.current?.getBoundingClientRect() ?? null);
    ctx.openSub(id);
  };
  // Opens to the right, or to the left when there's no room.
  const left = rect ? (rect.right + 4 + width > window.innerWidth - 8 ? rect.left - width - 4 : rect.right + 4) : 0;
  return (
    <>
      <button
        ref={ref}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseEnter={show}
        onClick={() => (open ? ctx.openSub(null) : show())}
        className={cn(ROW, open ? "bg-bg-200 text-text-100" : "text-text-200 hover:bg-bg-200")}
      >
        {IconCmp && <IconCmp className="h-4 w-4 shrink-0 text-text-400" strokeWidth={1.75} />}
        <span className="shrink-0">{label}</span>
        <span className="ml-auto flex min-w-0 items-center justify-end gap-1 text-text-400">
          {value !== undefined && <span className={cn("truncate text-[12px]", changed && "text-accent")}>{value}</span>}
          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        </span>
      </button>
      {open &&
        rect &&
        layer &&
        createPortal(
          <Panel
            left={left}
            top={rect.top - 6}
            width={width}
            onClose={ctx.close}
            onBack={() => {
              ctx.openSub(null);
              ref.current?.focus();
            }}
          >
            {children}
          </Panel>,
          layer,
        )}
    </>
  );
}

export const MenuSeparator = () => <div className="my-1.5 -mx-1.5 h-px bg-bg-300" />;

export const MenuHeading = ({ children }: { children: ReactNode }) => <p className="px-2 pt-1 pb-0.5 text-[12px] text-text-400">{children}</p>;

/** A search field at the top of a submenu (Move to › Folder). */
export function MenuSearch({ value, onChange, placeholder, onEnter }: { value: string; onChange: (v: string) => void; placeholder: string; onEnter?: () => void }) {
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        // Typed letters are the search's, not the menu's shortcuts; Escape still closes it.
        if (e.key !== "Escape") e.stopPropagation();
        if (e.key === "Enter") onEnter?.();
      }}
      placeholder={placeholder}
      aria-label={placeholder}
      className="mb-1 h-8 w-full rounded-[6px] border border-transparent bg-transparent px-2 text-[13px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent"
    />
  );
}
