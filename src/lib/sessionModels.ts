import { getActiveModels, PROVIDERS, type ModelInfo } from "@/lib/models";
import { hasKey, type Settings } from "@/lib/settings";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";

/** The models a session started from another one can run on: the ones the user switched on (the
 *  model picker's), with a key, and not an agent that runs its own terminal (those can't be
 *  driven from here). A provider's listed models aren't all chosen ones: every model Alibaba
 *  offers is in its list, and picking from all of them ran sessions on one the user never chose. */
export function drivableModels(settings: Settings): ModelInfo[] {
  return getActiveModels(settings).filter((m) => hasKey(settings, m.provider) && PROVIDERS[m.provider]?.kind !== "agent-cli");
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-.:/]+/g, "");
const bare = (s: string) => norm(s.replace(/^[\w-]+:/, "")).replace(/^(claude|anthropic|openai)/, "");

/** The model when every match is the same provider's (the first is its newest). The same model
 *  through two providers (DeepSeek V4.1 Flash on a custom endpoint and on Alibaba's) is the
 *  user's choice, not ours: picking the first sent a session's turns, and its bill, to the other
 *  one. */
function oneProvider(matches: ModelInfo[]): ModelInfo | undefined {
  return matches.every((m) => m.provider === matches[0].provider) ? matches[0] : undefined;
}

/** The models that fit `wanted` by name or id, to list first when it doesn't pick one alone. */
export function sessionModelCandidates(wanted: string, models: ModelInfo[]): ModelInfo[] {
  const n = norm(wanted);
  const b = bare(wanted);
  if (!n) return [];
  return models.filter((m) => [m.id, m.apiModel, m.name].some((s) => norm(s).includes(n) || (!!b && bare(s) === b)));
}

/** The model the user asked for, by id or by name as they'd say it ("opus", "gpt 5", "Sonnet
 *  4.5"): an exact id first, then the same name, then the only model whose name contains it.
 *  Undefined when nothing, or more than one model, fits. */
export function resolveSessionModel(wanted: string, models: ModelInfo[]): ModelInfo | undefined {
  const w = wanted.trim();
  if (!w) return undefined;
  const exact = models.find((m) => m.id === w || m.aliases?.includes(w));
  if (exact) return exact;
  const n = norm(w);
  const same = models.filter((m) => norm(m.id) === n || norm(m.apiModel) === n || norm(m.name) === n);
  if (same.length) return oneProvider(same);
  // An id from another provider's catalog ("anthropic:claude-haiku-5-5") for a model the user has
  // through another one (Claude Code's "Haiku 5.5"): compare without the provider and the brand.
  const b = bare(w);
  const sameBare = b ? models.filter((m) => bare(m.name) === b || bare(m.apiModel) === b || bare(m.id) === b) : [];
  if (sameBare.length) return oneProvider(sameBare);
  const partial = models.filter((m) => norm(m.name).includes(n) || norm(m.apiModel).includes(n));
  // Several versions of one family ("opus 4.1", "opus 4.5"): the first listed is the newest.
  return partial.length === 1 || (partial.length > 1 && partial.every((m) => m.provider === partial[0].provider)) ? partial[0] : undefined;
}

/** An effort the user named, in English or Spanish ("alto", "máximo"). */
export function resolveEffort(wanted: string | undefined): EffortLevel | undefined {
  if (!wanted) return undefined;
  const w = wanted.trim().toLowerCase();
  if ((EFFORT_LEVELS as string[]).includes(w)) return w as EffortLevel;
  const words: Record<string, EffortLevel> = {
    bajo: "low", baja: "low", minimal: "low",
    medio: "medium", media: "medium", normal: "medium",
    alto: "high", alta: "high",
    "extra high": "extra", xhigh: "extra", "muy alto": "extra",
    maximo: "max", máximo: "max", maximum: "max",
  };
  return words[w];
}
