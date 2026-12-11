import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { getMergedSnapshot } from "@/lib/settingsRuntime";
import { projectEntries, type ProjectEntry } from "./projectDirectory";
import { projectHost } from "./projectHost";
import type { Project } from "./types";

/** Settings › Nyxs Code › Projects, as it sits in settings.json under `projects`. Every field is
 *  optional: unset, projects behave as before (the app's model for coordinators, the coordinator's
 *  for threads). */
export interface ProjectModelSettings {
  /** The model a new project's coordinator starts on. */
  coordinatorModel?: string;
  /** The model and effort a thread runs on when its project names none. */
  threadModel?: string;
  threadEffort?: EffortLevel;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** The global project defaults, from the merged settings (or the object given). */
export function globalProjectModels(snapshot: unknown = getMergedSnapshot()): ProjectModelSettings {
  const raw = (snapshot as { projects?: Record<string, unknown> } | null)?.projects;
  if (!raw || typeof raw !== "object") return {};
  const effort = EFFORT_LEVELS.find((l) => l === raw.threadEffort);
  const coordinatorModel = text(raw.coordinatorModel);
  const threadModel = text(raw.threadModel);
  return { ...(coordinatorModel ? { coordinatorModel } : {}), ...(threadModel ? { threadModel } : {}), ...(effort ? { threadEffort: effort } : {}) };
}

/** The model a new project's coordinator starts on: the one chosen in the new project dialog, else
 *  the global default when it is still offered, else the app's. */
export function coordinatorStartModel(chosen: string | undefined, effectiveModel: string, known: (id: string) => boolean, global = globalProjectModels()): string {
  if (chosen) return chosen;
  return global.coordinatorModel && known(global.coordinatorModel) ? global.coordinatorModel : effectiveModel;
}

/** The models a new thread tries in order when nothing names one: the project's, then the global
 *  default. Empty: the coordinator's. */
export function threadModelCandidates(project: Pick<Project, "defaults"> | undefined, global = globalProjectModels()): string[] {
  return [...new Set([project?.defaults.model, global.threadModel].filter((m): m is string => !!m))];
}

/** The model a thread runs on by default: the project's, else the global default, else its
 *  coordinator's, else the app's. */
export function threadDefaultModel(project: Pick<Project, "defaults"> | undefined, coordinatorModel: string | undefined, effectiveModel: string, global = globalProjectModels()): string {
  return threadModelCandidates(project, global)[0] ?? coordinatorModel ?? effectiveModel;
}

/** The effort a thread runs at by default: the project's, else the global default (unset: the
 *  model's own). */
export function threadDefaultEffort(project: Pick<Project, "defaults"> | undefined, global = globalProjectModels()): EffortLevel | undefined {
  return project?.defaults.effort ?? global.threadEffort;
}

/** Every thread still listed (not archived), in every project. */
export function activeThreadIds(entries: ProjectEntry[] = projectEntries()): string[] {
  return entries.flatMap((e) => e.threads.map((t) => t.id));
}

/** Puts every active thread back on its default model and effort, dropping the ones chosen in
 *  its own settings; each runs on them from its next turn. Returns how many were changed. */
export async function resetActiveThreadsToDefault(entries: ProjectEntry[] = projectEntries()): Promise<number> {
  const reset = projectHost()?.resetThreadModels;
  const ids = activeThreadIds(entries);
  if (!reset || !ids.length) return 0;
  return reset(ids);
}
