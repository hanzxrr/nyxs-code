import { X } from "@/components/artifacts/design/claudeIcons";
import type { DesignScope } from "./scope";

/** The toast, and the notice with something to do about it. */
export function CanvasNotices({ toast, notice, setNotice, t }: Pick<DesignScope, "toast" | "notice" | "setNotice" | "t">) {
  return (
    <>
      {toast && (
        <div role="status" className="pointer-events-none absolute bottom-16 left-1/2 z-40 -translate-x-1/2 rounded-[6px] bg-text-100 px-3 py-1.5 text-[13px] text-bg-0 shadow-lg">
          {toast}
        </div>
      )}
      {notice && !toast && (
        <div role="status" className="absolute bottom-16 left-1/2 z-40 flex max-w-[min(560px,calc(100%-24px))] -translate-x-1/2 items-center gap-2 rounded-[6px] bg-text-100 py-1.5 pl-3 pr-1.5 text-[13px] text-bg-0 shadow-lg">
          <span className="min-w-0">{notice.text}</span>
          <button
            type="button"
            onClick={() => {
              notice.run();
              setNotice(null);
            }}
            className="shrink-0 rounded-[5px] bg-bg-0/15 px-2 py-1 text-[12px] font-medium hover:bg-bg-0/25"
          >
            {notice.action}
          </button>
          <button type="button" aria-label={t.dismiss} onClick={() => setNotice(null)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] hover:bg-bg-0/15">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
