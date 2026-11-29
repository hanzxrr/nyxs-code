import { useState } from "react";
import { CheckCheck, GitCommitHorizontal, GitPullRequest, MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { useSessionDirectory } from "@/lib/sessionDirectory";
import type { WrapUp, WrapUpAction } from "@/lib/turnWrapUp";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";

const ICONS: Record<WrapUpAction, typeof CheckCheck> = {
  commit: GitCommitHorizontal,
  create_pr: GitPullRequest,
  verify: CheckCheck,
};

/** The turn's wrap-up under the reply (turnWrapUp.ts): its recap, the question it asks and its
 *  next-step buttons. A button sends its step as the user's next message in the open session. */
export function WrapUpCard({ chatId, wrapUp, disabled }: { chatId?: string; wrapUp: WrapUp; disabled?: boolean }) {
  const t = useTranslations().wrapUp;
  const working = useSessionDirectory().find((e) => e.id === chatId)?.working ?? false;
  // Gone once one is used: the step is on its way, and a second click would send it twice.
  const [used, setUsed] = useState(false);
  const labels: Record<WrapUpAction, string> = { commit: t.commit, create_pr: t.createPr, verify: t.verify };
  const prompts: Record<WrapUpAction, string> = { commit: "/commit", create_pr: "/create-pr", verify: t.verifyPrompt };
  const run = (action: WrapUpAction) => {
    setUsed(true);
    window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: prompts[action] }));
  };

  return (
    <div className="my-2 max-w-xl rounded-[8px] border border-bg-300 bg-bg-100 p-3">
      {wrapUp.blocked && (
        <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
          {t.blocked}
        </span>
      )}
      <p className="text-[13px] leading-5 text-text-200">{wrapUp.recap}</p>
      {wrapUp.question && (
        <p className="mt-2 flex items-start gap-1.5 text-[13px] font-medium leading-5 text-text-100">
          <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0">{wrapUp.question}</span>
        </p>
      )}
      {!used && !!wrapUp.actions?.length && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {wrapUp.actions.map((action) => {
            const Icon = ICONS[action];
            return (
              <Button key={action} disabled={disabled || working || !chatId} onClick={() => run(action)} className="h-7 px-2.5 text-[12.5px]">
                <Icon className="h-3.5 w-3.5 text-text-300" aria-hidden />
                {labels[action]}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
