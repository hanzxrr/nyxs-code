import { Fragment, memo, useMemo, useState } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { parseGuide, type GuideStep } from "@/lib/rich/steps";
import { cn } from "@/lib/utils";
import { isShellLang } from "../commandRun";
import { CodeBlock, MarkdownText } from "../markdown";
import { RunnableCommand } from "../RunnableCommand";
import { CardSkeleton } from "./CardSkeleton";

const BUTTON = "inline-flex h-7 items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium transition-colors";
const SECONDARY = cn(BUTTON, "border border-bg-300 text-text-200 hover:bg-bg-200");

function StepBody({ step }: { step: GuideStep }) {
  return (
    <>
      {step.text && (
        <div className="text-text-200 [&_p:first-child]:mt-1 [&_p:last-child]:mb-1 [&_:is(p,li)]:text-[14px] [&_:is(p,li)]:leading-[1.6]">
          <MarkdownText text={step.text} />
        </div>
      )}
      {step.code && (isShellLang(step.lang!) ? <RunnableCommand lang={step.lang!} content={step.code} closed /> : <CodeBlock lang={step.lang!} content={step.code} />)}
    </>
  );
}

const CIRCLE = "grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-medium tabular-nums transition-colors";

/** A ```steps block: a guide to follow one step at a time, or read whole. Its commands run in
 *  place, as any command in the chat. */
export const StepsCard = memo(function StepsCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const guide = useMemo(() => (closed ? parseGuide(source) : null), [source, closed]);
  const [at, setAt] = useState(0);
  const [whole, setWhole] = useState(false);

  if (!closed) return <CardSkeleton kind="steps" label={t.preparingSteps} />;
  if (!guide) return <CodeBlock lang="json" content={source} />;
  const { steps, title } = guide;
  const total = steps.length;
  const last = at === total - 1;
  const stepLabel = (i: number) => t.step.replace("{n}", String(i + 1)).replace("{total}", String(total));

  return (
    <div className="my-3 w-full rounded-[8px] border border-bg-300 bg-bg-0 p-4">
      {title && <p className="mb-3 text-[13px] text-text-400">{title}</p>}
      {!whole && total > 1 && (
        <div className="mb-3 flex items-center gap-2 overflow-x-auto custom-scrollbar">
          {steps.map((s, i) => (
            <Fragment key={i}>
              {i > 0 && <span aria-hidden className={cn("h-px min-w-2 max-w-10 flex-1", i <= at ? "bg-text-400" : "bg-bg-300")} />}
              <button
                type="button"
                onClick={() => setAt(i)}
                aria-label={`${stepLabel(i)}: ${s.title}`}
                aria-current={i === at ? "step" : undefined}
                className={cn(CIRCLE, i === at ? "bg-text-100 text-bg-0" : "bg-bg-200 text-text-300 hover:bg-bg-300 hover:text-text-100")}
              >
                {i < at ? <ClaudeIcon name="Check" className="h-3.5 w-3.5" /> : i + 1}
              </button>
            </Fragment>
          ))}
        </div>
      )}
      {/* Every step stays in the list, the ones not shown too: a command started in one is still
          running, with its output, when the user comes back to it. */}
      <ol className="flex flex-col gap-4">
        {steps.map((s, i) => {
          const shown = whole || i === at;
          return (
            <li key={i} className={cn("min-w-0 gap-3", shown ? "flex" : "hidden")}>
              {whole && <span className={cn(CIRCLE, "bg-bg-200 text-text-300")}>{i + 1}</span>}
              <div className="min-w-0 flex-1">
                {s.title && <p className={cn("font-medium text-text-100", whole ? "flex min-h-7 items-center text-[15px]" : "text-[17px] leading-6")}>{s.title}</p>}
                <StepBody step={s} />
              </div>
            </li>
          );
        })}
      </ol>
      {total > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setWhole((w) => !w)} className={cn(BUTTON, "-ml-3 mr-auto text-text-400 hover:bg-bg-200 hover:text-text-100")}>
            {whole ? t.oneByOne : t.allSteps}
          </button>
          {!whole && at > 0 && !last && (
            <button type="button" onClick={() => setAt(at - 1)} className={SECONDARY}>
              {t.back}
            </button>
          )}
          {!whole &&
            (last ? (
              <button type="button" onClick={() => setAt(0)} className={SECONDARY}>
                <ClaudeIcon name="ArrowClockwise" className="h-3.5 w-3.5" />
                {t.startOver}
              </button>
            ) : (
              <button type="button" onClick={() => setAt(at + 1)} className={cn(BUTTON, "bg-text-100 text-bg-0 hover:opacity-90")}>
                {t.next}
              </button>
            ))}
        </div>
      )}
    </div>
  );
});
