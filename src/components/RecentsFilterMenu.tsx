import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ListFilter, Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n";
import { workspaceName } from "@/lib/workspace";
import { DEFAULT_RECENTS_FILTER, isRecentsFilterActive, type RecentsFilter } from "@/lib/recentsFilter";

type Opt = { value: string; label: string };
/** A submenu's block: the filter key its options set, under an optional small heading. */
type Block = { key: keyof RecentsFilter; heading?: string; opts: Opt[]; divided?: boolean };
type Row = { id: string; label: string; blocks: Block[]; showsValue: boolean };

const MAIN_W = 280;
const SUB_W = 200;
const itemCls = "w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[5px] text-left text-[13px] whitespace-nowrap transition-colors";

/**
 * Organizes the session list, laid out as Claude's desktop app does: group by and sort by, what to
 * show (the project and last-activity filters), a new section, back to the defaults, and "View
 * all" for every session, archived ones included. Its button sits in the first project row.
 */
export function RecentsFilterMenu({
  value,
  onChange,
  projects,
  onNewSection,
  onViewAll,
  className,
}: {
  value: RecentsFilter;
  onChange: (next: RecentsFilter) => void;
  projects: string[];
  onNewSection?: () => void;
  onViewAll?: () => void;
  className?: string;
}) {
  const t = useTranslations().recentsFilter;
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<string | null>(null);
  const [subTop, setSubTop] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); setSub(null); };

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
      setSub(null);
    };
    const onResize = () => { setOpen(false); setSub(null); };
    document.addEventListener("mousedown", h);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", h);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const ROWS: Row[] = [
    {
      id: "groupBy",
      label: t.groupBy,
      showsValue: true,
      blocks: [
        {
          key: "groupBy",
          opts: [
            { value: "date", label: t.date },
            { value: "project", label: t.project },
            { value: "state", label: t.state },
            { value: "prStatus", label: t.prStatus },
          ],
        },
        { key: "groupBy", divided: true, opts: [{ value: "none", label: t.none }] },
      ],
    },
    {
      id: "sort",
      label: t.sortBy,
      showsValue: true,
      blocks: [
        {
          key: "sort",
          opts: [
            { value: "recency", label: t.recency },
            { value: "created", label: t.created },
            { value: "alphabetical", label: t.alphabetical },
          ],
        },
      ],
    },
    {
      id: "show",
      label: t.show,
      showsValue: false,
      blocks: [
        {
          key: "project",
          heading: t.project,
          opts: [{ value: "all", label: t.allProjects }, ...projects.map((p) => ({ value: p, label: workspaceName(p) }))],
        },
        {
          key: "activity",
          heading: t.lastActivity,
          divided: true,
          opts: [
            { value: "1d", label: "1d" },
            { value: "3d", label: "3d" },
            { value: "7d", label: "7d" },
            { value: "30d", label: "30d" },
            { value: "all", label: t.all },
          ],
        },
      ],
    },
  ];

  const valueLabel = (row: Row) => {
    const key = row.blocks[0].key;
    return row.blocks.flatMap((b) => b.opts).find((o) => o.value === value[key])?.label ?? "";
  };
  const changed = (row: Row) => row.blocks.some((b) => value[b.key] !== DEFAULT_RECENTS_FILTER[b.key]);

  const toggle = () => {
    if (open) { close(); return; }
    setRect(btnRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };

  const activeRow = ROWS.find((r) => r.id === sub) ?? null;
  const subItems = activeRow ? activeRow.blocks.reduce((n, b) => n + b.opts.length + (b.heading ? 1 : 0), 0) : 0;

  let mainLeft = 8;
  let top = 8;
  if (rect) {
    // Opens from the button outward, past the sidebar's edge, like the folder and session menus.
    top = Math.min(rect.bottom + 4, window.innerHeight - 16);
    mainLeft = Math.max(8, Math.min(rect.left, window.innerWidth - MAIN_W - 8));
  }
  const subLeft = Math.min(mainLeft + MAIN_W + 4, window.innerWidth - SUB_W - 8);
  const openSub = (row: Row, el: HTMLElement) => { setSubTop(el.getBoundingClientRect().top); setSub(row.id); };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        data-tooltip={t.organize}
        aria-label={t.organize}
        aria-expanded={open}
        className={cn(
          "relative p-0.5 rounded transition-colors",
          open ? "text-text-100 bg-bg-300" : "text-text-400 hover:text-text-100 hover:bg-bg-300",
          className,
        )}
      >
        <ListFilter className="w-3.5 h-3.5" />
        {isRecentsFilterActive(value) && (
          <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-accent" />
        )}
      </button>

      {open && createPortal(
        <div ref={panelRef} className="fixed inset-0 z-[200] pointer-events-none">
          <div
            data-mod-menu
            role="menu"
            className="absolute pointer-events-auto bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl p-1"
            style={{ top, left: mainLeft, width: MAIN_W }}
          >
            {ROWS.map((row) => (
              <button
                key={row.id}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                onClick={(e) => (sub === row.id ? setSub(null) : openSub(row, e.currentTarget))}
                onMouseEnter={(e) => openSub(row, e.currentTarget)}
                className={cn(itemCls, sub === row.id ? "bg-bg-200 text-text-100" : "text-text-200 hover:bg-bg-200")}
              >
                <span className="shrink-0">{row.label}</span>
                <span className="flex min-w-0 items-center justify-end gap-1 text-text-400">
                  {row.showsValue && <span className={cn("truncate text-[12px]", changed(row) && "text-accent")}>{valueLabel(row)}</span>}
                  {!row.showsValue && changed(row) && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </span>
              </button>
            ))}
            <div className="my-1 mx-1.5 h-px bg-bg-300" />
            <button
              type="button"
              role="menuitem"
              onMouseEnter={() => setSub(null)}
              onClick={() => { close(); onNewSection?.(); }}
              className={cn(itemCls, "text-text-200 hover:bg-bg-200")}
            >
              <span className="min-w-0 truncate">{t.newSection}</span>
            </button>
            <div className="my-1 mx-1.5 h-px bg-bg-300" />
            <button
              type="button"
              role="menuitem"
              disabled={!isRecentsFilterActive(value)}
              onMouseEnter={() => setSub(null)}
              onClick={() => { onChange(DEFAULT_RECENTS_FILTER); close(); }}
              className={cn(itemCls, "text-text-200 enabled:hover:bg-bg-200 disabled:text-text-500")}
            >
              <span className="min-w-0 truncate">{t.reset}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseEnter={() => setSub(null)}
              onClick={() => { close(); onViewAll?.(); }}
              className={cn(itemCls, "text-text-200 hover:bg-bg-200")}
            >
              <span className="min-w-0 truncate">{t.viewAll}</span>
            </button>
          </div>

          {activeRow && (
            <div
              data-mod-menu
              role="menu"
              className="absolute pointer-events-auto max-h-80 overflow-y-auto custom-scrollbar bg-bg-100 border border-bg-300 rounded-[5px] shadow-2xl p-1"
              style={{
                top: Math.max(8, Math.min(subTop, window.innerHeight - Math.min(subItems * 32 + 24, 320) - 8)),
                left: subLeft,
                width: SUB_W,
              }}
            >
              {activeRow.blocks.map((block, bi) => (
                <div key={bi}>
                  {block.divided && <div className="my-1 mx-1.5 h-px bg-bg-300" />}
                  {block.heading && <p className="px-2.5 pt-1 pb-0.5 text-[11px] text-text-400">{block.heading}</p>}
                  {block.opts.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={value[block.key] === o.value}
                      onClick={() => { onChange({ ...value, [block.key]: o.value }); close(); }}
                      className={cn(itemCls, "text-text-200 hover:bg-bg-200")}
                    >
                      <span className="min-w-0 truncate">{o.label}</span>
                      {value[block.key] === o.value && <Check className="w-4 h-4 text-accent shrink-0" />}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
