import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { parseMascot } from "./threadMascot";
import { THREAD_FOCUS_MAX, THREAD_INSTRUCTIONS_MAX, THREAD_STATUSES, type ProjectSessionFields, type ThreadLocation, type ThreadSettings, type ThreadStatus } from "./types";

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

function location(v: unknown): ThreadLocation | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (o.kind === "local" && str(o.workspace)) return { kind: "local", workspace: o.workspace as string, ...(str(o.worktree) ? { worktree: o.worktree as string } : {}) };
  if (o.kind === "cloud" && str(o.cloudThreadId)) return { kind: "cloud", cloudThreadId: o.cloudThreadId as string, ...(str(o.branch) ? { branch: o.branch as string } : {}) };
  return undefined;
}

/** A folder of "Puede tocar" as stored: relative, `/` separated, without `.`, `..` or a leading
 *  or trailing slash. Null when it isn't one (absolute, or climbing out of the project). */
export function cleanAllowedPath(p: string): string | null {
  const parts: string[] = [];
  const raw = p.trim().replace(/\\/g, "/");
  if (!raw || /^[a-z]:/i.test(raw) || raw.startsWith("/")) return null;
  for (const seg of raw.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null;
    parts.push(seg);
  }
  return parts.length ? parts.join("/") : null;
}

/** A thread's stored settings, only the fields set and well formed. */
export function threadSettingsOf(v: unknown): ThreadSettings | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const mascot = parseMascot(o.mascot);
  const focus = str(o.focus)?.trim().slice(0, THREAD_FOCUS_MAX);
  const instructions = str(o.instructions)?.trim().slice(0, THREAD_INSTRUCTIONS_MAX);
  const paths = Array.isArray(o.allowedPaths) ? [...new Set(o.allowedPaths.filter((x): x is string => typeof x === "string").map(cleanAllowedPath).filter((x): x is string => !!x))] : [];
  const effort = EFFORT_LEVELS.includes(o.effort as EffortLevel) ? (o.effort as EffortLevel) : undefined;
  const out: ThreadSettings = {
    ...(mascot ? { mascot } : {}),
    ...(focus ? { focus } : {}),
    ...(instructions ? { instructions } : {}),
    ...(paths.length ? { allowedPaths: paths } : {}),
    ...(str(o.model) ? { model: o.model as string } : {}),
    ...(effort ? { effort } : {}),
    ...(typeof o.remindAt === "number" && Number.isFinite(o.remindAt) && o.remindAt > 0 ? { remindAt: o.remindAt } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/** The project fields of a chat or a saved meta, only those set and well formed: written into
 *  every save and read back from disk, so a session that isn't a project's carries none. */
export function projectFieldsOf(o: ProjectSessionFields | Record<string, unknown> | null | undefined): ProjectSessionFields {
  if (!o) return {};
  const r = o as Record<string, unknown>;
  const projectId = str(r.projectId);
  if (!projectId) return {};
  const role = r.projectRole === "coordinator" || r.projectRole === "thread" ? r.projectRole : undefined;
  const status = THREAD_STATUSES.includes(r.threadStatus as ThreadStatus) ? (r.threadStatus as ThreadStatus) : undefined;
  const loc = location(r.threadLocation);
  const settings = threadSettingsOf(r.threadSettings);
  return {
    projectId,
    ...(role ? { projectRole: role } : {}),
    ...(status ? { threadStatus: status } : {}),
    ...(str(r.threadTitle) ? { threadTitle: r.threadTitle as string } : {}),
    ...(loc ? { threadLocation: loc } : {}),
    ...(str(r.parentMessageId) ? { parentMessageId: r.parentMessageId as string } : {}),
    ...(str(r.threadPreview) ? { threadPreview: r.threadPreview as string } : {}),
    ...(typeof r.threadUpdatedAt === "number" ? { threadUpdatedAt: r.threadUpdatedAt } : {}),
    ...(typeof r.threadCloudSeq === "number" ? { threadCloudSeq: r.threadCloudSeq } : {}),
    ...(str(r.threadPrUrl) ? { threadPrUrl: r.threadPrUrl as string } : {}),
    ...(r.threadCloudReported === true ? { threadCloudReported: true } : {}),
    ...(settings ? { threadSettings: settings } : {}),
  };
}
