import { memo, useEffect, useMemo, useState } from "react";
import { Minus, Pause, Play, Plus } from "lucide-react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { copyText } from "@/lib/rich/copyText";
import { parseRecipe, writeAmount, type Recipe } from "@/lib/rich/recipe";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { ROUND } from "./buttons";
import { CopyAction } from "./CardAction";
import { CardSkeleton } from "./CardSkeleton";
import { PagePhoto } from "./PagePhoto";

const two = (n: number) => String(n).padStart(2, "0");
const clock = (s: number) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;

/** A step's timer: it counts by the clock, so it stays right with the window hidden. */
function Timer({ minutes }: { minutes: number }) {
  const t = useTranslations().richBlocks;
  const total = Math.round(minutes * 60);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [left, setLeft] = useState(total);
  useEffect(() => {
    if (endsAt === null) return;
    const id = window.setInterval(() => {
      const now = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      setLeft(now);
      if (!now) setEndsAt(null);
    }, 250);
    return () => window.clearInterval(id);
  }, [endsAt]);
  const running = endsAt !== null;
  const finished = left === 0;
  const toggle = () => {
    if (running) {
      setEndsAt(null);
      return;
    }
    const from = finished ? total : left;
    setLeft(from);
    setEndsAt(Date.now() + from * 1000);
  };
  const Icon = running ? Pause : Play;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${running ? t.stopTimer : t.startTimer}: ${clock(left)}`}
      className={cn(
        "ml-1.5 inline-flex items-center gap-1 rounded-[4px] px-1.5 align-baseline text-[13px] leading-5 tabular-nums transition-colors",
        finished ? "bg-success/15 text-success" : running ? "bg-accent/15 text-accent" : "bg-bg-200 text-text-300 hover:bg-bg-300",
      )}
    >
      {finished ? <ClaudeIcon name="Check" className="h-3 w-3" /> : <Icon className="h-3 w-3" aria-hidden />}
      {finished ? t.timeUp : clock(left)}
    </button>
  );
}

function asText(r: Recipe, line: (i: number) => string): string {
  return [r.title, "", ...r.ingredients.map((_, i) => `- ${line(i)}`), "", ...r.steps.map((s, i) => `${i + 1}. ${s.text}`), ...(r.notes ? ["", r.notes] : [])].join("\n");
}

const ROUND_BUTTON = "grid h-6 w-6 place-items-center rounded-[6px] bg-bg-200 text-text-300 transition-colors enabled:hover:bg-bg-300 enabled:hover:text-text-100 disabled:opacity-40";

/** A ```recipe block: its amounts follow the servings, its steps can be crossed off and timed. */
export const RecipeCard = memo(function RecipeCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const recipe = useMemo(() => (closed ? parseRecipe(source) : null), [source, closed]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [done, setDone] = useState<ReadonlySet<number>>(() => new Set());
  if (!closed) return <CardSkeleton kind="recipe" label={t.drawing} />;
  if (!recipe) return <CodeBlock lang="json" content={source} />;

  const servings = chosen ?? recipe.servings;
  const line = (i: number) => {
    const { amount, unit, name } = recipe.ingredients[i];
    return [amount && writeAmount((amount * servings) / recipe.servings, unit, getLanguage()), unit, name].filter(Boolean).join(" ");
  };
  const cross = (i: number) =>
    setDone((d) => {
      const next = new Set(d);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <div className="@container my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-0">
      <PagePhoto image={recipe.image} page={recipe.url} alt={recipe.title} className="h-44 @min-[44rem]:h-60" />
      <div className="flex flex-col gap-4 p-4">
        <div>
          <p className="text-[17px] font-medium leading-6 text-text-100">{recipe.title}</p>
          {recipe.text && <p className="mt-1 text-[14px] leading-[21px] text-text-300">{recipe.text}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t.lessServings} disabled={servings <= 1} onClick={() => setChosen(servings - 1)} className={ROUND_BUTTON}>
            <Minus className="h-3.5 w-3.5" aria-hidden />
          </button>
          <span aria-live="polite" className="min-w-5 text-center text-[14px] tabular-nums text-text-100">
            {servings}
          </span>
          <button type="button" aria-label={t.moreServings} disabled={servings >= recipe.servings * 10} onClick={() => setChosen(servings + 1)} className={ROUND_BUTTON}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </button>
          <span className="mr-auto text-[13px] text-text-400">{t.servings}</span>
          <CopyAction label={t.copyRecipe} copy={() => copyText(asText(recipe, line))} />
        </div>
        <section>
          <h4 className="mb-1.5 text-[14px] font-semibold text-text-100">{t.ingredients}</h4>
          <ul className="grid gap-x-6 gap-y-1 text-[14px] leading-5 text-text-200 @min-[28rem]:grid-cols-2 @min-[56rem]:grid-cols-3">
            {recipe.ingredients.map((_, i) => (
              <li key={i}>{line(i)}</li>
            ))}
          </ul>
        </section>
        <section>
          <h4 className="mb-2 text-[14px] font-semibold text-text-100">{t.method}</h4>
          <ol className="flex flex-col gap-3">
            {recipe.steps.map((s, i) => {
              const crossed = done.has(i);
              return (
                <li key={i} className={cn("flex items-start gap-3 transition-opacity", crossed && "opacity-60")}>
                  <button
                    type="button"
                    aria-pressed={crossed}
                    aria-label={t.step.replace("{n}", String(i + 1)).replace("{total}", String(recipe.steps.length))}
                    onClick={() => cross(i)}
                    className={cn(ROUND, crossed ? "bg-text-100 text-bg-0" : "bg-bg-200 text-text-300 hover:bg-bg-300")}
                  >
                    {crossed ? <ClaudeIcon name="Check" className="h-3.5 w-3.5" /> : i + 1}
                  </button>
                  <p className={cn("min-w-0 pt-1 text-[14px] leading-5 text-text-200", crossed && "line-through")}>
                    {s.text}
                    {s.minutes !== undefined && <Timer minutes={s.minutes} />}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
        {recipe.notes && (
          <div className="rounded-[6px] bg-bg-200 px-3 py-2.5 text-[13px] leading-[19px] text-text-300">
            <span className="font-medium text-text-100">{t.notes}:</span> {recipe.notes}
          </div>
        )}
      </div>
    </div>
  );
});
