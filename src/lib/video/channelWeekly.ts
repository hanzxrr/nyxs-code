import { computeNextRun, loadRoutines, newId, saveRoutines, type ScheduledTask } from "@/lib/scheduledTasks";

// The weekly review: a scheduled task of the user's, made only when they say yes, that they see,
// change and delete in Scheduled like any other.

/** Marks the task, so it isn't made twice. */
const TEMPLATE = "channel-review";
const MONDAY_MORNING = "0 10 * * 1";

const PROMPT =
  "Review my YouTube channel, in the language I use with you: call channel_review of the video tools, tell me what YouTube's numbers show and what you'd try in the next videos, and save that as a decision with channel_save. Never ask me for numbers. Don't make, change or publish anything.";

const same = (a: string | undefined, b: string) => (a ?? "").replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

const reviewOf = (tasks: ScheduledTask[], workspace: string) => tasks.find((t) => t.template === TEMPLATE && same(t.workspace, workspace));

export async function isWeeklyReviewOn(workspace: string): Promise<boolean> {
  return !!reviewOf((await loadRoutines()).tasks, workspace)?.enabled;
}

/** Only from the user's own yes. `name` is shown in Scheduled, in their language. */
export async function setWeeklyReview(workspace: string, on: boolean, name = "Weekly channel review"): Promise<void> {
  const data = await loadRoutines();
  const old = reviewOf(data.tasks, workspace);
  if (!old && !on) return;
  const task: ScheduledTask = { ...(old ?? { id: newId("task"), name, prompt: PROMPT, cron: MONDAY_MORNING, createdAt: Date.now(), workspace, template: TEMPLATE }), enabled: on };
  task.nextRunAt = on ? (computeNextRun(task) ?? undefined) : undefined;
  await saveRoutines({ ...data, tasks: old ? data.tasks.map((t) => (t.id === old.id ? task : t)) : [task, ...data.tasks] }, data);
}
