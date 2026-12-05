import { accountKey } from "@/lib/accountScope";
import { agentCliOf, cachedAgentCliPlanUsage } from "@/lib/agentCli";
import { cachedClaudePlanUsage, claudePlanRefusal, type PlanUsage } from "@/lib/claudeCodeUsage";
import { LIMIT_RESUME_PROMPT, RESUME_DELAY_MS } from "@/lib/limitAutoResume";
import type { ProviderId } from "@/lib/models";
import { sessionBridge } from "@/lib/sessionBridge";
import { sendAsUser } from "@/lib/sessionHost";
import type { ChatMessage } from "@/components/Message";
import { projectRoleOf } from "./projectDirectory";
import { projectHost } from "./projectHost";
import { projectById, projectsLoaded } from "./projectStore";

// "Continue threads automatically when usage limits reset" (a project's General settings, on
// unless turned off): a thread whose turn the usage limit ended (a 429, or Claude Code's plan
// refusing it) goes on by itself once the limit resets, with the same message as "Continue at"
// (limitAutoResume.ts). The reset time comes from the plan's usage when the app knows it; else it
// tries again every 30 minutes, since a turn the limit ends again sets the next try. Kept in
// localStorage, so the continuations outlive a restart of the app.

const KEY = "nyxs.projectLimitContinue.v1";
/** When the reset time isn't known, the next try. */
export const RETRY_MS = 30 * 60_000;
/** While the app's projects and sessions aren't ready yet (just started). */
const NOT_READY_MS = 5_000;

interface Pending {
  /** When the limit resets (ms); the turn goes RESUME_DELAY_MS after it. */
  at: number;
  projectId: string;
}

let pending: Record<string, Pending> | null = null;
let pendingKey = "";
let timer: ReturnType<typeof setTimeout> | null = null;

function load(): Record<string, Pending> {
  if (pending && pendingKey === accountKey(KEY)) return pending;
  pendingKey = accountKey(KEY);
  pending = {};
  try {
    const raw = JSON.parse(localStorage.getItem(pendingKey) || "{}") as Record<string, Partial<Pending>>;
    for (const [id, p] of Object.entries(raw ?? {})) if (typeof p?.at === "number" && typeof p.projectId === "string") pending[id] = { at: p.at, projectId: p.projectId };
  } catch {
    /* unreadable: nothing waits */
  }
  return pending;
}

function save(next: Record<string, Pending>): void {
  pending = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(pendingKey || accountKey(KEY), JSON.stringify(next));
    else localStorage.removeItem(pendingKey || accountKey(KEY));
  } catch {
    /* storage full: it still goes on while the app stays open */
  }
  schedule();
}

const LIMIT_RE = /usage limit|rate[ _-]?limit|too many requests|hit your limit|\b429\b/i;

/** Whether a turn's error is the usage limit: a 429 anywhere in it (the AI SDK wraps the last
 *  try's error), or its text. */
function isLimitError(err: unknown, depth = 0): boolean {
  if (!err || depth > 3) return false;
  if (typeof err === "string") return LIMIT_RE.test(err);
  if (typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  if (e.statusCode === 429 || e.status === 429) return true;
  if (typeof e.message === "string" && LIMIT_RE.test(e.message)) return true;
  return [e.lastError, e.cause, ...(Array.isArray(e.errors) ? e.errors : [])].some((x) => isLimitError(x, depth + 1));
}

/** When the plan's spent limits reset, from its last reading: the latest of them. */
function planReset(usage: PlanUsage | null, now: number): number | null {
  const resets = (usage?.limits ?? [])
    .filter((l) => l.utilization >= 100 && l.resetsAt)
    .map((l) => new Date(l.resetsAt!).getTime())
    .filter((t) => t > now);
  return resets.length ? Math.max(...resets) : null;
}

/** Whether the turn ended on the usage limit, and when that limit resets (null: unknown). */
export function usageLimitHit(err: unknown, provider: ProviderId | undefined, now = Date.now()): { until: number | null } | null {
  const refusal = provider === "claude-code" ? claudePlanRefusal() : null;
  if (!refusal && !isLimitError(err)) return null;
  if (refusal) return { until: refusal.until };
  const cli = provider ? agentCliOf(provider) : undefined;
  const usage = provider === "claude-code" ? cachedClaudePlanUsage() : cli ? cachedAgentCliPlanUsage(cli) : null;
  return { until: planReset(usage, now) };
}

/** Sets the thread `chatId` to go on when the limit resets, if its project wants it. Returns
 *  when (the reset, or the next try), or null when it doesn't continue. */
export function scheduleLimitContinue(chatId: string, until: number | null, now = Date.now()): number | null {
  const role = projectRoleOf(chatId);
  if (role?.role !== "thread") return null;
  const project = projectById(role.projectId);
  if (!project || project.paused || project.continueAfterLimits === false) return null;
  const at = until && until > now ? until : now + RETRY_MS;
  save({ ...load(), [chatId]: { at, projectId: project.id } });
  return at;
}

/** When the thread goes on by itself, if it waits for a limit. */
export function limitContinueAt(chatId: string): number | null {
  return load()[chatId]?.at ?? null;
}

/** The thread's line saying it waits for the limit. Empty text: the model never reads it. */
export function limitWaitNotice(at: number): ChatMessage {
  return { id: crypto.randomUUID(), role: "assistant", content: "", createdAt: Date.now(), notice: { kind: "limitWait", items: [], until: at + RESUME_DELAY_MS } };
}

async function fire(): Promise<void> {
  timer = null;
  const now = Date.now();
  const entries = load();
  const due = Object.entries(entries).filter(([, p]) => now >= p.at + RESUME_DELAY_MS);
  if (!due.length) return schedule();
  const host = projectHost();
  const bridge = sessionBridge();
  if (!projectsLoaded() || !host?.ensureLoaded || !bridge) {
    timer = setTimeout(() => void fire(), NOT_READY_MS);
    return;
  }
  const next = { ...entries };
  for (const [id] of due) delete next[id];
  save(next);
  const refusal = claudePlanRefusal();
  for (const [id, p] of due) {
    const project = projectById(p.projectId);
    // Paused, or the setting turned off meanwhile: it doesn't go on.
    if (!project || project.paused || project.continueAfterLimits === false) continue;
    if (!(await host.ensureLoaded(id).catch(() => false))) continue;
    // The plan turned a request away again meanwhile: wait for that reset instead.
    if (refusal && host.sessionModel?.(id)?.model?.startsWith("claude-code:")) {
      save({ ...load(), [id]: { at: refusal.until, projectId: p.projectId } });
      continue;
    }
    const out = await bridge
      .send(undefined, id, LIMIT_RESUME_PROMPT, { message: { content: LIMIT_RESUME_PROMPT, notice: { kind: "limit", items: [] } } })
      .catch(() => "missing" as const);
    // An agent that runs its own terminal doesn't take a session's message: it goes as the user's.
    if (out === "unsupported") sendAsUser(id, LIMIT_RESUME_PROMPT);
  }
}

/** Sets the timer for the next thread to go on. */
function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const times = Object.values(load()).map((p) => p.at);
  if (!times.length) return;
  const wait = Math.max(0, Math.min(...times) + RESUME_DELAY_MS - Date.now());
  // setTimeout can't wait longer than ~24 days; it checks again then.
  timer = setTimeout(() => void fire(), Math.min(wait, 2 ** 31 - 1));
}

let started = false;

/** Picks up the continuations an earlier run left, once. */
export function startLimitContinue(): void {
  if (started) return;
  started = true;
  schedule();
}

export function resetLimitContinueForTests(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  pending = null;
  pendingKey = "";
  started = false;
}
