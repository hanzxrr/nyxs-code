import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreGlyph } from "@/components/panel/icons";
import { useSessionMenu, type SessionMenuProps } from "@/components/sidebar/useSessionMenu";
import { isComposingKey } from "@/lib/imeKeys";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The open session's name in the title bar, over the start of the chat, with the menu its row has
 *  in the sidebar (which may be closed). A click on the name edits it in place. */
export function SessionTitle({ id, title, ...menuProps }: SessionMenuProps & { id: string; title: string }) {
  const tm = useTranslations().sidebarMenu;
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const { chatMenu, setChatMenu, renameSessionTitle, sessionMenu } = useSessionMenu({
    ...menuProps,
    onRename: () => startRename(),
  });
  const startRename = () => {
    cancelled.current = false;
    setDraft(title);
  };
  const name = title || tm.untitled;

  return (
    <div data-tauri-drag-region className="flex min-w-0 max-w-[min(480px,32vw)] items-center gap-0.5 self-stretch pl-[17px] max-[639px]:hidden">
      {draft === null ? (
        <button
          type="button"
          aria-label={`${tm.rename}: ${name}`}
          data-tooltip={tm.rename}
          onClick={startRename}
          className="-ml-2 h-7 min-w-0 truncate rounded-md px-2 text-left text-[14px] leading-5 text-text-100 transition-colors hover:bg-bg-200"
        >
          {name}
        </button>
      ) : (
        <input
          autoFocus
          aria-label={tm.rename}
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposingKey(e)) e.currentTarget.blur();
            if (e.key === "Escape") {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            if (!cancelled.current) renameSessionTitle(id, draft);
            setDraft(null);
          }}
          className="-ml-[9px] w-72 min-w-0 rounded-[5px] border border-accent bg-bg-0 px-2 py-[2px] text-[14px] leading-5 text-text-100 outline-none"
        />
      )}
      <button
        type="button"
        aria-label={tm.sessionOptions}
        aria-haspopup="menu"
        aria-expanded={!!chatMenu}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setChatMenu({ id, x: r.left, y: r.bottom + 4, above: r.top - 4 });
        }}
        className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-bg-200 hover:text-text-100", chatMenu ? "bg-bg-200 text-text-100" : "text-text-300")}
      >
        <MoreGlyph className="h-5 w-5" />
      </button>
      {createPortal(sessionMenu, document.body)}
    </div>
  );
}
