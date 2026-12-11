import { projectById, projectFiles, projectFilesDir, projectMemory, projectMemoryFiles } from "./projectStore";
import { findThread, projectRoleOf } from "./projectDirectory";
import { wrapUpAvailable } from "@/lib/turnWrapUp";
import { MEMORY_INDEX_PATH, PROJECT_MEMORY_MAX, type Project, type ProjectRole, type ThreadSettings } from "./types";

/** The project tools by their MCP name, with the built-in models' name. */
export const PROJECT_TOOL_NAMES = {
  start_thread: "StartThread",
  message_thread: "MessageThread",
  read_thread: "ReadThread",
  list_threads: "ListThreads",
  set_thread_status: "SetThreadStatus",
  ask_decision: "AskDecision",
  update_memory: "UpdateMemory",
  read_memory: "ReadMemory",
  write_memory: "WriteMemory",
  delete_memory: "DeleteMemory",
  list_memory: "ListMemory",
  report: "Report",
  // Every session's but a project's (turnWrapUp.ts); here so the prompts name it the same way.
  wrap_up: "WrapUp",
} as const;

export type ProjectToolMcpName = keyof typeof PROJECT_TOOL_NAMES;

/** How the agent names a tool: the built-in models by their own name, a CLI by the MCP one
 *  (`mcpPrefix` "mcp__nyxs-sessions__" for Claude Code, "" when the server's own instructions
 *  name them). */
export type ToolNamer = (mcp: ProjectToolMcpName) => string;
export const builtinNamer: ToolNamer = (mcp) => PROJECT_TOOL_NAMES[mcp];
export const mcpNamer = (prefix: string): ToolNamer => (mcp) => `${prefix}${mcp}`;

function folders(p: Project): string {
  const lines = p.repos.map((r) => `- ${[r.path, r.gitUrl, r.branch && `branch ${r.branch}`].filter(Boolean).join(" · ")}`);
  return lines.length ? `Its repositories:\n${lines.join("\n")}` : "";
}

/** Where the coordinator's threads run, and when to pick the other place. */
function whereLine(p: Project): string {
  const canCloud = p.repos.some((r) => r.gitUrl);
  if (!canCloud) return "Threads run on this computer, each in its own worktree. (The Nyxs cloud needs a repository URL in the project's settings.)";
  const def = p.defaults.where === "cloud" ? "in the Nyxs cloud" : "on this computer";
  return `Threads run ${def} by default. A cloud thread ("where": "cloud") clones the repository in an isolated container, keeps working with this computer off and opens a draft pull request; a local one ("where": "local") works in a worktree here and can use what is only on this computer. Pick the other place only when the user asks or the task needs it.`;
}

/** At most this much of the context files' text goes into the prompt; the rest is read on demand. */
const FILES_INLINE_BUDGET = 24_000;

/** The project's context files: where they are, and the small ones' text. `dir` is where the
 *  session reads them (none for a cloud thread, which only gets their text). */
export function filesSection(p: Project, dir: string | null): string {
  const list = projectFiles(p.id);
  if (!list.length) return "";
  let budget = FILES_INLINE_BUDGET;
  const inline: string[] = [];
  const listed: string[] = [];
  for (const f of list) {
    const text = f.text ?? "";
    if (text && text.length <= budget) {
      budget -= text.length;
      inline.push(`### ${f.rel}\n\`\`\`\n${text.replace(/```/g, "ˋˋˋ")}\n\`\`\``);
    } else listed.push(`- ${f.rel} (${Math.max(1, Math.round(f.size / 1024))} KB)`);
  }
  const where = dir ? `They are copies in ${dir}; read them there when you need them.` : "Their text is below; the others aren't available here.";
  return [
    `## Project files\nThe user added these files as context for the project. ${where}`,
    ...inline,
    listed.length ? `Not included here:\n${listed.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

/** The project memory: the whole index, and only the list of the other files, which
 *  the session reads with the tool when it needs one. */
export function memorySection(p: Project, name: ToolNamer): string {
  const memory = projectMemory(p.id).trim();
  const files = projectMemoryFiles(p.id);
  const list = files.length ? files.map((f) => `- ${f.path} (${kb(f.size)})`).join("\n") : "None yet.";
  return `## Project memory
Every session of the project (the coordinator and each thread) shares this memory, and it outlives them. Its index, ${MEMORY_INDEX_PATH}, is below in full. The other memory files are only listed: read one with ${name("read_memory")} when its topic matters for your task.
When you learn something another session will need (a decision and why, a command that works, a convention, where things are, a trap and its fix), save it with ${name("write_memory")}: the detail in a file such as /notes/<topic>.md, and one line pointing to it in ${MEMORY_INDEX_PATH}, which stays short (at most ${PROJECT_MEMORY_MAX} characters). It is not a diary of your task. Fix what turns out wrong, and delete what no longer helps with ${name("delete_memory")}.

### ${MEMORY_INDEX_PATH}
${memory || "(empty so far)"}

### Memory files
${list}`;
}

function shared(p: Project, name: ToolNamer): string {
  const instructions = p.instructions.trim();
  const goal = p.goal?.trim();
  return [
    goal && `## What the project is for\nThe user's aim for this project, in their words:\n\n${goal}`,
    instructions && `## Project instructions\nThe user wrote these for every session of the project. Follow them unless the user says otherwise.\n\n${instructions}`,
    memorySection(p, name),
    filesSection(p, projectFilesDir(p.id)),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The folder of the context files of the project `chatId` belongs to, which its agent may
 *  read besides its own folder. */
export function projectFilesDirFor(chatId: string | undefined | null): string | null {
  const role = projectRoleOf(chatId);
  return role && projectFiles(role.projectId).length ? projectFilesDir(role.projectId) : null;
}

export function coordinatorPrompt(p: Project, name: ToolNamer): string {
  return `# This conversation is the Nyxs project "${p.name}"
You are the project's coordinator. The user talks to you here as one continuous conversation about the project; the real work happens in threads: separate Nyxs sessions with their own context, each in its own git worktree of the project's folder, that report back here. The user sees each thread as a card in this conversation and in the project's overview (waiting on you, working, to review, resolved).
${folders(p)}

- Answer quick questions yourself: about the project, its code, or what the threads did. Reading files for that is fine.
- For each real task (a change to the code, a bug to investigate, anything longer than a couple of minutes), open a thread with ${name("start_thread")}. One thread per independent task; when one message asks for several unrelated things, open one thread for each. Give it a short title and complete instructions: it can't see this conversation.
- ${whereLine(p)}
- A follow-up in the area of an existing thread goes to that thread with ${name("message_thread")}, not to a new one. ${name("list_threads")} lists them and ${name("read_thread")} reads one.
- Never do long work yourself: don't edit the project's files and don't run long commands here.
- After starting or messaging threads, don't wait for them: if you still have other work (more threads to start, something else the user asked), carry on with it; only when nothing is left, end your turn with one short line. Their reports arrive here as messages: then tell the user in a sentence or two what the thread did or what it needs. When a thread or the user needs to choose between 2 to 4 clear options, ask with ${name("ask_decision")}; the choice comes back as the user's next message.
- When the user is done with a thread's work, mark it with ${name("set_thread_status")} (resolved, or idle to set it aside).
- Keep the project's memory (below) up to date: when you or a thread's report teach something that should last (a decision, a convention, where things are), save it with ${name("write_memory")}. When the user asks to change or forget something in it, do it there.

${shared(p, name)}`;
}

/** What the user set for this one thread: its focus, its own instructions and the folders it may
 *  change (the gate refuses writes elsewhere; this tells the agent before it tries). */
function threadOwn(s: ThreadSettings | undefined): string {
  if (!s) return "";
  const instructions = s.instructions?.trim();
  return [
    s.focus && `This thread's focus: ${s.focus}.`,
    instructions && `## Thread instructions\nThe user wrote these for this thread, on top of the project's. Follow both; where they disagree, these win.\n\n${instructions}`,
    s.allowedPaths?.length &&
      `## Folders this thread may change\nCreate and edit files only under these folders of your worktree: ${s.allowedPaths.join(", ")}. Writes anywhere else are refused. Reading the rest of the project is fine. If the task needs a change elsewhere, don't work around it (no shell writes): report "needs_input" and say which file.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function threadPrompt(p: Project, name: ToolNamer, settings?: ThreadSettings): string {
  return `# You are a thread of the Nyxs project "${p.name}"
The project's coordinator opened this session for one task; its first message has the instructions. You work in your own git worktree of the project's folder, on your own branch, so other threads' changes don't get in the way.
${folders(p)}

- Do the whole task here. Commit your work on your branch when it is done, unless the instructions say otherwise.
- When you finish, fail or need the user, call ${name("report")} with a short summary: what you did, the branch, what is left. Status "review" when it's done, "needs_input" when you need an answer (put the question in the text), "failed" when you can't do it. "working" is only for a progress note on long work.
- Ending your turn without ${name("report")} counts as "review", with your last message as the summary.
- Before you report, save in the project memory what you learned that other threads will need (${name("write_memory")}, see below): they start from it instead of finding it out again.

${[threadOwn(settings), shared(p, name)].filter(Boolean).join("\n\n")}`;
}

/** How a session outside a project ends a turn that did work (turnWrapUp.ts); a project's
 *  threads report to their coordinator instead. */
export function wrapUpPrompt(name: ToolNamer): string {
  return `# Ending a turn
When a turn did work (you changed files, ran commands, or finished or got stuck on a task), call ${name("wrap_up")} once the work is done: a 2-3 sentence recap whose first sentence says where the task stands, a question only if you need an answer, blocked when you can't go on without the user, and up to 2 next-step buttons. Then end the turn with your final message to the user, as visible text (not in your reasoning): what you did, what you found and what is left, written in full as you would without the card. The recap is a short card over the chat box that goes away with the next message, and its first sentence becomes the session's status in the sidebar: it doesn't replace your final message, which stays in the chat. Don't call it for a plain answer or a quick chat reply.`;
}

/** The part of a project session's system prompt about its project, or "" outside a project
 *  (only how to wrap a turn up, when that is on). */
export function projectPromptFor(chatId: string | undefined | null, name: ToolNamer = builtinNamer): string {
  const role = projectRoleOf(chatId);
  const project = projectById(role?.projectId);
  if (!role || !project) return wrapUpAvailable(chatId) ? wrapUpPrompt(name) : "";
  return promptFor(project, role.role, name, role.role === "thread" ? findThread(chatId!)?.settings : undefined);
}

export function promptFor(p: Project, role: ProjectRole, name: ToolNamer, settings?: ThreadSettings): string {
  return role === "coordinator" ? coordinatorPrompt(p, name) : threadPrompt(p, name, settings);
}
