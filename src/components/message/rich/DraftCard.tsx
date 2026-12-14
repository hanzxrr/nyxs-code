import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Mail } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { invoke } from "@/lib/ipc";
import { copyText } from "@/lib/rich/copyText";
import { mailtoUrl, parseDraft } from "@/lib/rich/draft";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { PRIMARY, TAB, TAB_OFF, TAB_ON } from "./buttons";
import { CopyAction } from "./CardAction";
import { Drawing } from "./Drawing";

const ROW = "flex items-baseline gap-2 border-b border-bg-200 px-4 py-2 text-[14px]";

/** A ```draft block: an email or a message to finish here and take where it goes. */
export const DraftCard = memo(function DraftCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const draft = useMemo(() => (closed ? parseDraft(source) : null), [source, closed]);
  const [at, setAt] = useState(0);
  // What the user changed, by version.
  const [edits, setEdits] = useState<Record<number, { subject?: string; text?: string }>>({});
  const body = useRef<HTMLTextAreaElement>(null);
  const version = draft?.versions[at];
  const text = edits[at]?.text ?? version?.text ?? "";
  // As tall as its text: the chat scrolls, not the message.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  if (!closed) return <Drawing label={t.writing} />;
  if (!draft || !version) return <CodeBlock lang="json" content={source} />;

  const subject = edits[at]?.subject ?? version.subject ?? "";
  const edit = (change: { subject?: string; text?: string }) => setEdits((e) => ({ ...e, [at]: { ...e[at], ...change } }));
  const mail = draft.email ? mailtoUrl(draft.to, subject, text) : null;

  return (
    <div className="my-3 w-[40rem] max-w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100">
      {draft.versions.length > 1 && (
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-bg-200 px-3 py-2 custom-scrollbar">
          {draft.versions.map((v, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={cn(TAB, i === at ? TAB_ON : TAB_OFF)}>
              {v.label ?? i + 1}
            </button>
          ))}
        </div>
      )}
      {draft.to && (
        <p className={ROW}>
          <span className="text-text-400">{t.to}</span>
          <span className="min-w-0 truncate text-text-200">{draft.to}</span>
        </p>
      )}
      {draft.email && (
        <label className={ROW}>
          <span className="text-text-400">{t.subject}</span>
          <input value={subject} onChange={(e) => edit({ subject: e.target.value })} className="min-w-0 flex-1 bg-transparent text-text-100 outline-none" />
        </label>
      )}
      <textarea
        ref={body}
        value={text}
        onChange={(e) => edit({ text: e.target.value })}
        aria-label={t.message}
        spellCheck={false}
        className="block w-full resize-none overflow-hidden bg-transparent px-4 py-3 text-[15px] leading-[1.65] text-text-100 outline-none"
      />
      <div className="flex items-center justify-end gap-1.5 px-3 pb-3">
        <CopyAction label={t.copyMessage} copy={() => copyText(text)} />
        {mail && (
          <button type="button" onClick={() => void invoke("agent_open_external", { url: mail }).catch(() => undefined)} className={PRIMARY}>
            <Mail className="h-3.5 w-3.5" aria-hidden />
            {t.openInMail}
          </button>
        )}
      </div>
    </div>
  );
});
