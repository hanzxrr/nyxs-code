import { useLayoutEffect, useRef, useState } from "react";
import { MessageSquare, Plus } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CODE_TEXT_SM } from "@/lib/appearance";
import { FileIcon } from "@/components/views/FileIcon";
import { splitPath } from "./tree";
import {
  cancelDiffComment,
  clearDiffComments,
  diffDraft,
  editDiffComment,
  removeDiffComment,
  sendDiffReview,
  updateDiffComment,
  useDiffComments,
  type DiffComment,
} from "@/lib/diffComments";

/** The "+" in a diff line's gutter, shown while the line is hovered. */
export function CommentButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations().diffComments;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t.add}
      className="absolute left-0.5 top-0.5 z-[1] flex h-4 w-4 items-center justify-center rounded-[4px] bg-accent text-white opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100 transition-opacity"
    >
      <Plus className="h-3 w-3" />
    </button>
  );
}

/** The box a comment is written in. A refresh that moves its line draws it again elsewhere: the
 *  text, the focus and the cursor go with it (`diffDraft`). */
function CommentEditor({ id, workspace }: { id: string; workspace: string }) {
  const t = useTranslations().diffComments;
  const [text, setText] = useState(() => diffDraft(id).text);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const draft = diffDraft(id);
    if (!el) return;
    if (draft.focused) {
      el.focus();
      el.setSelectionRange(...draft.selection);
    }
    return () => {
      draft.focused = document.activeElement === el;
      draft.selection = [el.selectionStart, el.selectionEnd];
    };
  }, [id]);
  const onSave = (next: string) => updateDiffComment(workspace, id, next);
  const onCancel = () => cancelDiffComment(workspace, id);
  const save = () => { if (text.trim()) onSave(text.trim()); };
  return (
    <div className="my-1 mx-3 rounded-[8px] border border-bg-300 bg-bg-100 p-2 font-sans">
      <textarea
        ref={box}
        value={text}
        onChange={(e) => { setText(e.target.value); diffDraft(id).text = e.target.value; }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); onCancel(); return; }
          // Ctrl+Enter keeps this comment and sends them all.
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            if (text.trim()) onSave(text.trim());
            sendDiffReview(workspace, t);
          }
        }}
        placeholder={t.placeholder}
        rows={3}
        className="w-full resize-y rounded-[6px] border border-bg-300 bg-bg-0 px-2 py-1.5 text-[13px] text-text-100 placeholder:text-text-500 focus:border-accent focus:outline-none"
      />
      <div className="mt-1.5 flex items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-3 py-1 rounded-[6px] text-[12.5px] text-text-200 border border-bg-300 bg-bg-0 hover:bg-bg-200">
          {t.cancel}
        </button>
        <button type="button" onClick={save} disabled={!text.trim()} className="px-3 py-1 rounded-[6px] text-[12.5px] font-medium bg-text-100 text-bg-0 hover:opacity-90 disabled:opacity-40">
          {t.save}
        </button>
      </div>
    </div>
  );
}

function CommentCard({ comment, workspace }: { comment: DiffComment; workspace: string }) {
  const t = useTranslations().diffComments;
  if (comment.editing) return <CommentEditor id={comment.id} workspace={workspace} />;
  return (
    <div className="my-1 mx-3 flex items-start gap-2 rounded-[8px] border border-bg-300 bg-bg-100 px-2.5 py-1.5 font-sans">
      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] text-text-100">{comment.text}</p>
      <button type="button" onClick={() => editDiffComment(workspace, comment.id)} className="shrink-0 text-[12px] text-text-400 hover:text-text-100">{t.edit}</button>
      <button type="button" onClick={() => removeDiffComment(workspace, comment.id)} className="shrink-0 text-[12px] text-text-400 hover:text-red-500">{t.remove}</button>
    </div>
  );
}

/** What a line of the diff can be commented as. */
export interface LineTarget {
  side: "old" | "new";
  line: number;
  code: string;
}

/** Under a diff line: its comments, each as a card or as the box it's being written in. */
export function LineComments({ workspace, path, target }: { workspace: string; path: string; target: LineTarget | null }) {
  const all = useDiffComments(workspace);
  if (!target) return null;
  const here = all.filter((c) => c.path === path && c.side === target.side && c.line === target.line);
  if (!here.length) return null;
  return <>{here.map((c) => <CommentCard key={c.id} comment={c} workspace={workspace} />)}</>;
}

/** Comments whose line isn't drawn, each under the line as it was when it was written. */
function LooseComments({ comments, workspace }: { comments: DiffComment[]; workspace: string }) {
  return comments.map((c) => (
    <div key={c.id}>
      <div className={cn("flex font-mono leading-[1.667] border-l-[3px] border-l-transparent", CODE_TEXT_SM)}>
        <span className="w-12 shrink-0 pr-3 text-right select-none text-[color:var(--code-line)]">{c.line}</span>
        <span className="min-w-0 pl-4 pr-4 truncate whitespace-pre">{c.code}</span>
      </div>
      <CommentCard comment={c} workspace={workspace} />
    </div>
  ));
}

/** Above a file's lines: its comments on a line that changed, was deleted or is folded. */
export function FileLooseComments({ workspace, path, isDrawn }: { workspace: string; path: string; isDrawn: (side: "old" | "new", line: number) => boolean }) {
  const loose = useDiffComments(workspace).filter((c) => c.path === path && (c.line === null || !isDrawn(c.side, c.line)));
  return loose.length ? <LooseComments comments={loose} workspace={workspace} /> : null;
}

/** Above the diff: the comments on files that have no lines in it (any more). */
export function OtherFilesComments({ workspace, hasLines }: { workspace: string; hasLines: (path: string) => boolean }) {
  const loose = useDiffComments(workspace).filter((c) => !hasLines(c.path));
  if (!loose.length) return null;
  return (
    <div className="max-h-[40%] shrink-0 overflow-y-auto border-b border-bg-300 py-1 custom-scrollbar">
      {[...new Set(loose.map((c) => c.path))].map((path) => {
        const { name, dir } = splitPath(path);
        return (
          <div key={path}>
            <div className="flex items-center gap-2 px-3 py-1.5">
              <FileIcon name={name} className="!w-3.5 !h-3.5" />
              <span className="min-w-0 truncate text-[13px] text-text-100">
                {name}
                {dir && <span className="ml-1.5 text-[12px] text-text-400">{dir}</span>}
              </span>
            </div>
            <LooseComments comments={loose.filter((c) => c.path === path)} workspace={workspace} />
          </div>
        );
      })}
    </div>
  );
}

/** Above the diff while there are comments: how many, send them all, or drop them. */
export function ReviewBar({ workspace }: { workspace: string }) {
  const t = useTranslations().diffComments;
  const count = useDiffComments(workspace).filter((c) => c.text).length;
  if (!count) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-bg-300 bg-bg-100 px-3 py-1.5">
      <MessageSquare className="h-3.5 w-3.5 text-accent" />
      <span className="text-[12.5px] text-text-200">{count === 1 ? t.countOne : t.count.replace("{n}", String(count))}</span>
      <span className="flex-1" />
      <button type="button" onClick={() => clearDiffComments(workspace)} className="text-[12.5px] text-text-400 hover:text-text-100">
        {t.discard}
      </button>
      <button
        type="button"
        onClick={() => sendDiffReview(workspace, t)}
        className={cn("inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] text-[12.5px] font-medium bg-text-100 text-bg-0 hover:opacity-90")}
      >
        {t.send}
        <kbd className="font-sans text-[11px] opacity-70">Ctrl+Enter</kbd>
      </button>
    </div>
  );
}
