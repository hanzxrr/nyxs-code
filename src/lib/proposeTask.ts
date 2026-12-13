import { projectRoleOf } from "@/lib/projects/projectDirectory";
import { sessionBridge } from "@/lib/sessionBridge";
import type { SessionToolDef } from "@/lib/sessionTools";
import { addPendingTask, loadPendingTasks, pendingTasksOf, setPendingTaskStatus } from "@/lib/pendingTasks";

// An agent that notices work apart from its task (a bug in another module, a follow-up, a
// cleanup) proposes it instead of doing it or opening a session for it (a
// "spawn task" chip). The chat draws the call as a card with "New session" and "Do it here"
// (ProposedTaskCard); one the user doesn't take waits in the folder's pending tasks
// (pendingTasks.ts), shown in the sidebar.

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A ProposeTask call's input, checked. */
export function proposalOf(input: unknown): { title: string; message: string } | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const title = str(i.title).replace(/\s+/g, " ").trim().slice(0, 80);
  const message = str(i.message).trim();
  return title && message ? { title, message } : null;
}

export const PROPOSE_TASK_TOOL: SessionToolDef = {
  name: "ProposeTask",
  mcpName: "propose_task",
  description:
    "Propose a task you noticed that is apart from what the user asked (a bug elsewhere, a follow-up, a cleanup, a missing test) instead of doing it now or creating a session for it. " +
    "The user sees a card with \"New session\" and \"Do it here\"; one they don't take waits in their pending tasks for this folder. " +
    "Then carry on with your own task. Propose only what is worth the user's time, at most a few per turn. Not for what the user asked you to do (except an unrelated request your rules say to offer this way), and when the user asks for a new session, use create_session instead.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", description: "A short title for the task, as the user will see it (at most 80 characters)." },
      message: {
        type: "string",
        description: "What the session that takes it is told: everything it needs (what and where, why, how to check it), as it can't see this conversation.",
      },
    },
    required: ["title", "message"],
    additionalProperties: false,
  },
  readOnly: true,
  // Proposing is only worth it unprompted: deferred, the model never thinks of it.
  alwaysLoad: true,
  run: async (input, ctx) => {
    const proposal = proposalOf(input);
    if (!proposal) throw new Error("Pass a title and the task's message.");
    const workspace = ctx.chat ? sessionBridge()?.workspaceOf?.(ctx.chat) : null;
    if (!workspace) throw new Error("Tasks are kept per project folder, and this session has none.");
    await addPendingTask(workspace, { id: newId(), ...proposal, fromSession: ctx.chat, createdAt: Date.now() });
    return `Proposed "${proposal.title}" to the user. Don't start it yourself: carry on with your task.`;
  },
};

/** How many pending tasks an agent is reminded of: the newest. */
const LISTED = 10;
const listed = (workspace: string) =>
  pendingTasksOf(workspace).slice(0, LISTED).map((t) => `- ${t.id}: ${t.title}`).join("\n");

/** The folder's pending tasks, for an agent that is closing its turn: the one it has just solved
 *  would stay in the user's list otherwise. Empty when there are none. */
export async function pendingTasksNote(chatId: string | undefined | null): Promise<string> {
  const workspace = chatId ? sessionBridge()?.workspaceOf?.(chatId) : null;
  if (!workspace || projectRoleOf(chatId)) return "";
  await loadPendingTasks(workspace);
  const tasks = listed(workspace);
  return tasks ? `The user's pending tasks in this folder:\n${tasks}\nIf this turn's work fully solved one, mark it with resolve_task; leave the rest alone and don't mention them.` : "";
}

/** The other end of ProposeTask: an agent that solved a pending task, or checked that it was
 *  solved, takes it off the user's list. */
export const RESOLVE_TASK_TOOL: SessionToolDef = {
  name: "ResolveTask",
  mcpName: "resolve_task",
  description:
    "Mark one of the user's pending tasks in this folder (tasks agents proposed and the user hasn't taken) as done, so it leaves their list. " +
    "Only when all of it is solved: you just did it, or you checked in the code that it already was. Never to tidy the list or because a task seems old.",
  inputSchema: {
    type: "object",
    properties: { task: { type: "string", description: "The task's id, or its exact title." } },
    required: ["task"],
    additionalProperties: false,
  },
  readOnly: true,
  run: async (input, ctx) => {
    const wanted = str((input as Record<string, unknown> | null)?.task).trim();
    const workspace = ctx.chat ? sessionBridge()?.workspaceOf?.(ctx.chat) : null;
    if (!workspace) throw new Error("Tasks are kept per project folder, and this session has none.");
    await loadPendingTasks(workspace);
    const task = pendingTasksOf(workspace).find((t) => t.id === wanted || t.title.toLowerCase() === wanted.toLowerCase());
    if (!task) throw new Error(`No pending task "${wanted}". ${listed(workspace) ? `Pending:\n${listed(workspace)}` : "There are none pending."}`);
    await setPendingTaskStatus(workspace, task.id, "done", ctx.chat ?? undefined);
    return `Marked "${task.title}" as done.`;
  },
};

/** The tools, in the sessions that get them: not a project's coordinator or threads, which hand
 *  out work through the project. */
export function proposeTaskToolsFor(chatId: string | undefined | null): SessionToolDef[] {
  return projectRoleOf(chatId) ? [] : [PROPOSE_TASK_TOOL, RESOLVE_TASK_TOOL];
}

/** The tasks a reply proposed, from its tool details, in the order it proposed them (one per title). */
export function proposalsOf(message: { role: string; toolData?: Record<string, { proposal?: { title: string; message: string } }> } | undefined): { title: string; message: string }[] {
  if (message?.role !== "assistant" || !message.toolData) return [];
  const out: { title: string; message: string }[] = [];
  for (const d of Object.values(message.toolData)) {
    if (d?.proposal && !out.some((p) => p.title === d.proposal!.title)) out.push(d.proposal);
  }
  return out;
}
