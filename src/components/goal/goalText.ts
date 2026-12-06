import { tokensLabel } from "@/components/message/liveFormat";
import type { useTranslations } from "@/lib/i18n";

type GoalT = ReturnType<typeof useTranslations>["goal"];

/** A goal's time so far, by its largest unit ("20 s", "38 min", "1 h 05 min"), as Claude Code
 *  shows it. */
export function goalDuration(t: GoalT, ms: number): string {
  if (ms < 60_000) return t.seconds.replace("{n}", String(Math.max(1, Math.round(ms / 1000))));
  const total = Math.round(ms / 60_000);
  if (total < 60) return t.minutes.replace("{n}", String(total));
  return t.hours.replace("{h}", String(Math.floor(total / 60))).replace("{m}", String(total % 60).padStart(2, "0"));
}

export const goalTurns = (t: GoalT, n: number) => (n === 1 ? t.turnsOne : t.turnsMany.replace("{count}", String(n)));

/** "38 min · 3 turns · 85.2k tokens": what is known of it, in that order. */
export function goalMeta(t: GoalT, parts: { time?: string; turns?: number; tokens?: number }): string {
  return [parts.time, parts.turns ? goalTurns(t, parts.turns) : "", parts.tokens ? tokensLabel(parts.tokens) : ""].filter(Boolean).join(" · ");
}

/** "5 sub-agents and 1 command". */
export function goalWork(t: GoalT, agents = 0, shells = 0): string {
  const a = agents ? (agents === 1 ? t.agentsOne : t.agentsMany.replace("{count}", String(agents))) : "";
  const s = shells ? (shells === 1 ? t.shellsOne : t.shellsMany.replace("{count}", String(shells))) : "";
  return a && s ? t.and.replace("{a}", a).replace("{b}", s) : a || s;
}
