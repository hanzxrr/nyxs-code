import { memo } from "react";

/** Where a chapter of the session starts (MarkChapter, chapters.ts): its title over a line. The
 *  chapter index finds it by `data-chapter-id`. */
function ChapterDividerView({ id, title }: { id: string; title: string }) {
  return (
    <div data-chapter-id={id} className="my-5 flex items-center gap-3" role="separator" aria-label={title}>
      <span className="shrink-0 text-[12px] font-medium uppercase tracking-wide text-text-400">{title}</span>
      <span className="h-px flex-1 bg-bg-300" aria-hidden />
    </div>
  );
}

export const ChapterDivider = memo(ChapterDividerView);
