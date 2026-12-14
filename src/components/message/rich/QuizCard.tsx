import { memo, useMemo, useState } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { parseQuiz, type QuizQuestion } from "@/lib/rich/quiz";
import { cn } from "@/lib/utils";
import { CodeBlock, Highlighted } from "../markdown";
import { PRIMARY, QUIET, SECONDARY } from "./buttons";
import { CardSkeleton } from "./CardSkeleton";
import { Segments } from "./Segments";

const LETTERS = "ABCDEFGHIJ";

/** A question's or an answer's words, with the names between backticks as code. It goes inside
 *  buttons, so it has none of its own. */
function Words({ text }: { text: string }) {
  return text.split(/`([^`]+)`/).map((part, i) =>
    i % 2 ? (
      <code key={i} className="rounded-[4px] bg-bg-300/60 px-1 font-mono text-[0.9em]">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

function QuestionCode({ q }: { q: QuizQuestion }) {
  if (!q.code) return null;
  return (
    <pre className="block w-full whitespace-pre-wrap rounded-[6px] bg-bg-200 px-3 py-2.5 text-left font-mono text-[13px] leading-[20px] [overflow-wrap:anywhere]">
      <Highlighted code={q.code} lang={q.lang} />
    </pre>
  );
}

function Options({ q, picked, onPick }: { q: QuizQuestion; picked: number | undefined; onPick: (i: number) => void }) {
  const t = useTranslations().richBlocks;
  const answered = picked !== undefined;
  return (
    <div className="flex flex-col gap-1.5">
      {q.options.map((o, i) => {
        const right = answered && i === q.correct;
        const wrong = answered && i === picked && !right;
        return (
          <button
            key={i}
            type="button"
            disabled={answered}
            onClick={() => onPick(i)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-[6px] border px-2.5 py-2 text-left text-[14px] leading-5 transition-colors",
              right ? "border-success/50 bg-success/10 text-text-100" : wrong ? "border-danger/50 bg-danger/10 text-text-100" : "border-bg-300 text-text-200 enabled:hover:bg-bg-200",
              answered && !right && !wrong && "opacity-60",
            )}
          >
            <span
              className={cn(
                "grid h-5 w-5 shrink-0 place-items-center rounded-[4px] text-[11px] font-medium",
                right ? "bg-success text-bg-0" : wrong ? "bg-danger text-bg-0" : "bg-bg-200 text-text-400",
              )}
            >
              {right ? <ClaudeIcon name="Check" className="h-3.5 w-3.5" /> : wrong ? <ClaudeIcon name="X" className="h-3.5 w-3.5" /> : LETTERS[i]}
            </span>
            <span className="min-w-0 flex-1 break-words">
              <Words text={o} />
            </span>
            {(right || wrong) && <span className={cn("shrink-0 text-[12px]", right ? "text-success" : "text-danger")}>{right ? t.correct : t.incorrect}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Results({ questions, picks }: { questions: QuizQuestion[]; picks: Record<number, number> }) {
  const t = useTranslations().richBlocks;
  const right = questions.filter((q, i) => picks[i] === q.correct).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline gap-3">
        <span className="text-[32px] font-medium leading-9 text-text-100">{Math.round((right / questions.length) * 100)} %</span>
        <span className="text-[13px] text-text-400">{t.score.replace("{n}", String(right)).replace("{total}", String(questions.length))}</span>
      </div>
      <ol className="flex flex-col gap-3">
        {questions.map((q, i) => {
          const ok = picks[i] === q.correct;
          return (
            <li key={i} className="flex gap-2.5">
              <ClaudeIcon name={ok ? "Check" : "X"} className={cn("mt-0.5 h-4 w-4 shrink-0", ok ? "text-success" : "text-danger")} />
              <div className="min-w-0">
                <p className="text-[14px] leading-5 text-text-100">
                  <Words text={q.question} />
                </p>
                {!ok && <p className="mt-0.5 text-[13px] leading-[18px] text-text-400">{t.rightWas.replace("{a}", q.answer)}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A ```quiz block: questions to answer one by one with their score at the end, or the same ones as
 *  cards to turn over. */
export const QuizCard = memo(function QuizCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const quiz = useMemo(() => (closed ? parseQuiz(source) : null), [source, closed]);
  const [chosen, setChosen] = useState<"quiz" | "cards" | null>(null);
  const [at, setAt] = useState(0);
  const [picks, setPicks] = useState<Record<number, number>>({});
  // The hint of a question, or the back of a card.
  const [open, setOpen] = useState(false);
  if (!closed) return <CardSkeleton kind="quiz" label={t.drawing} />;
  if (!quiz) return <CodeBlock lang="json" content={source} />;

  const mode = chosen ?? quiz.mode;
  const { questions } = quiz;
  const total = questions.length;
  const done = mode === "quiz" && at === total;
  const q = questions[Math.min(at, total - 1)];
  const picked = picks[at];
  const last = at === total - 1;
  const go = (n: number) => {
    setAt(n);
    setOpen(false);
  };
  const restart = () => {
    setPicks({});
    go(0);
  };

  return (
    <div className="my-3 w-full rounded-[8px] border border-bg-300 bg-bg-0 p-4">
      {(quiz.title || quiz.both) && (
        <div className="mb-3 flex min-h-7 items-center justify-between gap-3">
          <p className="min-w-0 truncate text-[13px] text-text-400">{quiz.title}</p>
          {quiz.both && (
            <Segments
              value={mode}
              label={t.view}
              options={[
                { value: "quiz", label: t.quiz },
                { value: "cards", label: t.flashcards },
              ]}
              onChange={(m) => {
                setChosen(m);
                restart();
              }}
            />
          )}
        </div>
      )}

      {done ? (
        <Results questions={questions} picks={picks} />
      ) : mode === "quiz" ? (
        <div key={at}>
          <div className="mb-3 flex flex-col gap-2.5">
            <p className="text-[17px] font-medium leading-6 text-text-100">
              <Words text={q.question} />
            </p>
            <QuestionCode q={q} />
          </div>
          <Options q={q} picked={picked} onPick={(i) => setPicks((p) => ({ ...p, [at]: i }))} />
          <div role="status" className="text-[14px] leading-[21px] text-text-300">
            {picked !== undefined ? (
              <p className="mt-3">
                <span className="font-medium text-text-100">{picked === q.correct ? t.thatsRight : t.notQuite}</span> {q.why && <Words text={q.why} />}
              </p>
            ) : (
              open && q.hint && (
                <p className="mt-3">
                  <Words text={q.hint} />
                </p>
              )
            )}
          </div>
        </div>
      ) : (
        <button
          key={at}
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-44 w-full flex-col items-center justify-center gap-3 rounded-[6px] border border-bg-300 bg-bg-100 px-8 py-6 text-center transition-colors hover:bg-bg-200"
        >
          <span key={String(open)} className="flex animate-fade-in flex-col items-center gap-2">
            <span className="text-[17px] font-medium leading-6 text-text-100">
              <Words text={open ? q.answer : q.question} />
            </span>
            {!open && <QuestionCode q={q} />}
            {open && q.why && (
              <span className="text-[14px] leading-[21px] text-text-300">
                <Words text={q.why} />
              </span>
            )}
          </span>
          <span className="text-[12px] text-text-400">{open ? t.seeQuestion : t.seeAnswer}</span>
        </button>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-auto text-[12px] tabular-nums text-text-400">{!done && `${at + 1} / ${total}`}</span>
        {mode === "quiz" && !done && q.hint && picked === undefined && !open && (
          <button type="button" onClick={() => setOpen(true)} className={QUIET}>
            {t.hint}
          </button>
        )}
        {at > 0 && !done && (
          <button type="button" onClick={() => go(at - 1)} className={SECONDARY}>
            {t.back}
          </button>
        )}
        {done || (mode === "cards" && last) ? (
          <button type="button" onClick={restart} className={SECONDARY}>
            <ClaudeIcon name="ArrowClockwise" className="h-3.5 w-3.5" />
            {t.startOver}
          </button>
        ) : (
          <button type="button" disabled={mode === "quiz" && picked === undefined} onClick={() => go(at + 1)} className={PRIMARY}>
            {mode === "quiz" && last ? t.results : t.next}
          </button>
        )}
      </div>
    </div>
  );
});
