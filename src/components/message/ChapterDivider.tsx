import { memo } from "react";
import { WavyDivider } from "@/components/ui/WavyDivider";

/** Where a chapter of the session starts (MarkChapter, chapters.ts): its title centered between two
 *  wavy lines. The chapter index finds it by `data-chapter-id`. */
function ChapterDividerView({ id, title }: { id: string; title: string }) {
  return (
    <div data-chapter-id={id} className="my-5 flex items-center gap-3" role="separator" aria-label={title}>
      <WavyDivider className="min-w-0 flex-1 text-bg-300" />
      <span className="shrink-0 text-[13px] text-text-300">{title}</span>
      <WavyDivider className="min-w-0 flex-1 text-bg-300" />
    </div>
  );
}

export const ChapterDivider = memo(ChapterDividerView);
