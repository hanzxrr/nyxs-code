import { useState } from "react";
import { CheckCheck, GitCommitHorizontal, GitPullRequest, ListChecks, MessageCircleQuestion, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProposedTaskRow } from "@/components/message/ProposedTaskCard";
import { useTranslations } from "@/lib/i18n";
import { sendAsUser } from "@/lib/sessionHost";
import { clearWrapUp, closeWrapUp, wrapUpClosed, wrapUpLabel, wrapUpPrompt, type WrapUp, type WrapUpAction } from "@/lib/turnWrapUp";

const ICONS: Record<WrapUpAction, typeof CheckCheck> = {
  commit: GitCommitHorizontal,
  create_pr: GitPullRequest,
  verify: CheckCheck,
};

/**
 * The last turn's card over the composer, as the session recap shows there: its wrap-up
 * (turnWrapUp.ts: recap, the question it asks, the replies it offers, next-step buttons) and the tasks it proposed
 * (proposeTask.ts), in one card rather than cards between the reply's texts. It goes with the
 * next message, or for good when closed, which also takes the recap off the session's row in
 * the sidebar.
 */
export function WrapUpTray({
  chatId,
  replyId,
  wrapUp,
  proposals = [],
  suggestion,
}: {
  chatId: string;
  replyId: string;
  wrapUp?: WrapUp | null;
  proposals?: { title: string; message: string }[];
  /** The next-prompt suggestion for this reply: offered as the reply when the wrap-up has none. */
  suggestion?: string;
}) {
  const t = useTranslations().wrapUp;
  const [closed, setClosed] = useState(() => wrapUpClosed(replyId));
  if (closed || (!wrapUp && !proposals.length)) return null;
  // Models often leave `replies` out: the suggestion the app guessed for this reply stands in.
  const replies = wrapUp?.replies?.length ? wrapUp.replies : suggestion ? [suggestion] : [];

  const close = () => {
    closeWrapUp(replyId);
    if (wrapUp) clearWrapUp(chatId);
    setClosed(true);
  };

  return (
    <div role="status" className="relative z-0 mx-2 md:mx-0 mb-2 flex items-start gap-2 rounded-[8px] border border-bg-300 bg-bg-100 py-2 pl-3.5 pr-1.5 text-[13px] text-text-200">
      {wrapUp && <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-text-400" aria-hidden />}
      <div className="min-w-0 flex-1 leading-5">
        {wrapUp && (
          <>
            {wrapUp.blocked && (
              <span className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                {t.blocked}
              </span>
            )}
            <p>
              <span className="font-medium text-text-100">{t.title}</span>
              <span className="text-text-400"> · </span>
              {wrapUp.recap}
            </p>
            {wrapUp.question && (
              <p className="mt-1.5 flex items-start gap-1.5 font-medium text-text-100">
                <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0">{wrapUp.question}</span>
              </p>
            )}
            {!!replies.length && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {replies.map((reply) => (
                  <Button key={reply} onClick={() => sendAsUser(chatId, reply)} className="h-7 px-2.5 text-[12.5px]">
                    {reply}
                  </Button>
                ))}
              </div>
            )}
            {!!wrapUp.actions?.length && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {wrapUp.actions.map((action) => {
                  const Icon = ICONS[action];
                  return (
                    <Button key={action} onClick={() => sendAsUser(chatId, wrapUpPrompt(action))} className="h-7 px-2.5 text-[12.5px]">
                      <Icon className="h-3.5 w-3.5 text-text-300" aria-hidden />
                      {wrapUpLabel(action, t)}
                    </Button>
                  );
                })}
              </div>
            )}
          </>
        )}
        {proposals.map((p, i) => (
          <div key={p.title} className={wrapUp || i > 0 ? "mt-2.5 border-t border-bg-300 pt-2.5" : undefined}>
            <ProposedTaskRow chatId={chatId} title={p.title} message={p.message} />
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={close}
        aria-label={t.close}
        className="shrink-0 rounded-[6px] p-1 text-text-400 hover:bg-bg-200 hover:text-text-200"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
