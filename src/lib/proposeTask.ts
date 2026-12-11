import { projectRoleOf } from "@/lib/projects/projectDirectory";
import { sessionBridge } from "@/lib/sessionBridge";
import type { SessionToolDef } from "@/lib/sessionTools";
import { addPendingTask } from "@/lib/pendingTasks";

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

/** The tool, in the sessions that get it: not a project's coordinator or threads, which hand
 *  out work through the project. */
export function proposeTaskToolsFor(chatId: string | undefined | null): SessionToolDef[] {
  return projectRoleOf(chatId) ? [] : [PROPOSE_TASK_TOOL];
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
