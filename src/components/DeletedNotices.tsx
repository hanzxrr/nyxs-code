import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppearance } from "@/lib/appearance";
import { DELETED_NOTICE_MS, deletedNotices, dismissDeletedNotice, subscribeDeletedNotices, undoDeleted, type DeletedNotice } from "@/lib/deletedNotices";
import { useTranslations } from "@/lib/i18n";

function Notice({ notice }: { notice: DeletedNotice }) {
  const t = useTranslations();
  const ts = t.sidebar;
  const keep = useAppearance().keepPopups;
  // It doesn't leave from under the pointer on its way to "Undo".
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (keep || over) return;
    const timer = setTimeout(() => dismissDeletedNotice(notice.id), DELETED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice.id, keep, over]);
  // Only the title is cut when it's long, never what happened to it.
  const [before, after] = ts.deletedNotice.split("{title}");
  return (
    <div
      role="status"
      data-webview-hole
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      className="flex items-center gap-2 rounded-[8px] border border-bg-300 bg-bg-100 px-3 py-2.5 shadow-2xl animate-fade-in"
    >
      <p className="flex min-w-0 flex-1 text-[13px] leading-snug text-text-200">
        {notice.failed ? (
          ts.undoDeleteFailed
        ) : notice.count > 1 ? (
          ts.deletedNoticeMany.replace("{count}", String(notice.count))
        ) : (
          <>
            <span className="shrink-0 whitespace-pre">{before}</span>
            <span className="truncate">{notice.title}</span>
            <span className="shrink-0 whitespace-pre">{after}</span>
          </>
        )}
      </p>
      {!notice.failed && <Button onClick={() => void undoDeleted(notice)}>{ts.undoDelete}</Button>}
      <button
        type="button"
        onClick={() => dismissDeletedNotice(notice.id)}
        aria-label={t.announcements.close}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-text-400 transition-colors hover:bg-bg-200 hover:text-text-200"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/** The sessions just deleted, newest last, in the corner stack. */
export function DeletedNotices() {
  const notices = useSyncExternalStore(subscribeDeletedNotices, deletedNotices);
  return (
    <>
      {notices.slice(-3).map((n) => (
        <Notice key={n.id} notice={n} />
      ))}
    </>
  );
}
