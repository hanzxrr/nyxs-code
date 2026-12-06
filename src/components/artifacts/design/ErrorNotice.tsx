import { useState } from "react";
import { Chat, TriangleAlert, X } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import { CascadeMenu } from "../CascadeMenu";

export interface BoardErrors {
  id: string;
  title: string;
  errors: string[];
}

/** The errors chip of the canvas's top bar: how many script errors its artboards
 *  have, and a panel listing them by artboard (each can be dismissed, or shown on the canvas)
 *  with a button that asks Nyxs to fix them. */
export function ErrorNotice({
  boards,
  open,
  onOpen,
  onShow,
  onShowAll,
  onDismiss,
  onFix,
  t,
}: {
  boards: BoardErrors[];
  /** The panel is open (the chip, or an artboard's own notice, opens it). */
  open: boolean;
  onOpen: (open: boolean) => void;
  onShow: (id: string) => void;
  /** Selects every artboard with errors and brings them into view. */
  onShowAll?: () => void;
  onDismiss: (id: string) => void;
  onFix: () => void;
  t: Record<string, string>;
}) {
  const [chip, setChip] = useState<HTMLButtonElement | null>(null);
  const count = boards.reduce((n, b) => n + b.errors.length, 0);
  if (!count) return null;
  return (
    <>
      <button
        ref={setChip}
        type="button"
        data-menu-trigger
        aria-expanded={open}
        aria-label={t.showErrorsOn.replace("{n}", String(boards.length))}
        onClick={() => onOpen(!open)}
        className={cn(
          "pointer-events-auto flex h-9 items-center gap-1.5 rounded-[8px] border border-bg-300 bg-bg-100 px-2.5 text-[13px] text-[#b26b00] shadow-sm hover:bg-bg-200 dark:text-[#e6a23c]",
          open && "bg-bg-200",
        )}
      >
        <TriangleAlert className="h-4 w-4" />
        {(count === 1 ? t.errorCountOne : t.errorCount).replace("{count}", String(count))}
      </button>
      {open && chip && (
        <CascadeMenu anchor={{ rect: chip.getBoundingClientRect(), align: "end" }} width={340} onClose={() => onOpen(false)} label={t.artboardsWithErrors}>
          <div className="px-2 pb-1.5 pt-1 text-[12px] font-medium text-text-300">{t.artboardsWithErrors}</div>
          <div className="max-h-72 overflow-y-auto custom-scrollbar">
            {boards.map((b) => (
              <div key={b.id} className="group/err flex items-start gap-1 rounded-[6px] px-2 py-1.5 hover:bg-bg-200">
                <button
                  type="button"
                  aria-label={t.errorsOnArtboard.replace("{title}", b.title)}
                  onClick={() => {
                    onOpen(false);
                    onShow(b.id);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="flex items-center gap-1.5 text-[13px] text-text-100">
                    <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-[#b26b00] dark:text-[#e6a23c]" />
                    <span className="truncate">{b.title}</span>
                  </span>
                  {b.errors.map((e) => (
                    <span key={e} className="mt-0.5 line-clamp-2 block break-words pl-5 font-mono text-[11px] leading-snug text-text-400">
                      {e}
                    </span>
                  ))}
                </button>
                <button
                  type="button"
                  aria-label={t.dismissErrorNotice.replace("{title}", b.title)}
                  onClick={() => onDismiss(b.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-300 hover:text-text-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-1 flex flex-col gap-1 border-t border-bg-300 px-1 pt-1.5">
            {onShowAll && boards.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  onOpen(false);
                  onShowAll();
                }}
                className="flex h-8 w-full items-center justify-center rounded-[6px] text-[13px] text-text-100 hover:bg-bg-200"
              >
                {t.showAllWithErrors}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onOpen(false);
                onFix();
              }}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] bg-text-100 text-[13px] font-medium text-bg-0 hover:opacity-90"
            >
              <Chat className="h-4 w-4" />
              {t.askNyxsToFix}
            </button>
          </div>
        </CascadeMenu>
      )}
    </>
  );
}
