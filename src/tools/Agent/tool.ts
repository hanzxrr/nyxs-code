import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { summarizeTasks } from "@/lib/taskRegistry";
import { getTaskRegistry } from "@/lib/taskRegistrySingleton";
import { resolveSubagentType, buildAgentToolDescription } from "@/tools/Agent/types";
import type { ToolContext } from "@/tools/context";
import { checkGate } from "@/tools/gate";
import { emitDetachedAgent, settleDetached, trackDetached, whileAgentRuns } from "@/lib/detachedAgents";

export function addAgentTools(tools: ToolSet, ctx: ToolContext): void {
  const { gate, runSubagent, subagentModels, extraAgents } = ctx;
  if (!runSubagent) return;
  const registry = getTaskRegistry();
  tools.Agent = tool({
    description: buildAgentToolDescription(subagentModels, extraAgents),
    inputSchema: z.object({
      description: z.string().describe("A short (3-5 word) description of the task."),
      prompt: z.string().describe("The task for the agent to perform."),
      subagent_type: z
        .string()
        .optional()
        .describe("The type of specialized agent to use for this task (defaults to general-purpose). Ignored when fork is true."),
      model: z
        .string()
        .optional()
        .describe("Optional model id to run this agent with. Omit to inherit the current model."),
      fork: z
        .boolean()
        .optional()
        .describe("Fork yourself: the agent inherits this conversation's full context and gets the complete toolset."),
    }),
    execute: async ({ description, prompt, subagent_type, model, fork }) => {
      // Its own signal (the turn's stop still reaches it), so it can outlive this call (detachAgents).
      const own = new AbortController();
      const run = runSubagent({
        description,
        prompt,
        subagentType: resolveSubagentType(subagent_type, extraAgents).type,
        model,
        fork,
        signal: own.signal,
        detachable: true,
      }).then(
        (report) => ({ ok: true as const, report }),
        (e: unknown) => ({ ok: false as const, report: `Sub-agent failed: ${e instanceof Error ? e.message : String(e)}` }),
      );
      const chatId = ctx.sessionKey;
      if (!chatId) return (await run).report;
      let release = () => {};
      const letGo = new Promise<null>((resolve) => {
        release = whileAgentRuns(chatId, () => resolve(null));
      });
      const done = await Promise.race([run, letGo]);
      release();
      if (done) return done.report;
      // The user sent a message ("Send now"): this call returns so the main agent can read it, and
      // the sub-agent goes on as a background task whose report wakes the chat when it ends.
      const id = `task_${crypto.randomUUID().slice(0, 8)}`;
      registry.create(id, description, own);
      registry.start(id);
      trackDetached(chatId, id, own);
      emitDetachedAgent({ kind: "started", chatId, id, title: description });
      void run.then(({ ok, report }) => {
        settleDetached(chatId, id);
        const stopped = own.signal.aborted;
        if (stopped) registry.stop(id);
        else {
          registry.appendOutput(id, report);
          registry.finish(id, ok ? "done" : "failed", ok ? undefined : report);
        }
        emitDetachedAgent({ kind: "finished", chatId, id, title: description, status: stopped ? "stopped" : ok ? "completed" : "failed", report });
      });
      return `The user sent a new message while this sub-agent was working, so this call returned early. The sub-agent was NOT stopped: it keeps working in the background as task ${id} ("${description}"). Its report reaches you in this chat automatically when it finishes, even after this turn ends, so don't poll it or start the same work again. Read the user's message and answer it; TaskOutput ${id} shows its progress and TaskStop ${id} cancels it if the user asks.`;
    },
  });
  tools.TaskCreate = tool({
    description: `Launch a sub-agent that runs IN THE BACKGROUND and return its task id immediately (don't wait for it).

When to use:
- For independent, longer-running work you want to run while you continue (e.g. "investigate X" in parallel with your main task).
- Returns a task id. Use TaskList to see all tasks, TaskOutput <id> to read a task's result/status, and TaskStop <id> to cancel one.
- Prefer the regular Agent tool when you need the result right now (it waits and returns the report).`,
    inputSchema: z.object({
      description: z.string().describe("A short (3-5 word) label for the task."),
      prompt: z.string().describe("The task for the background sub-agent to perform."),
      subagent_type: z.string().optional().describe("The specialized agent type (defaults to general-purpose)."),
    }),
    execute: async ({ description, prompt, subagent_type }) => {
      const id = `task_${crypto.randomUUID().slice(0, 8)}`;
      const controller = new AbortController();
      registry.create(id, description, controller);
      registry.start(id);
      void runSubagent({
        description,
        prompt,
        subagentType: resolveSubagentType(subagent_type, extraAgents).type,
        signal: controller.signal,
      })
        .then((report) => {
          registry.appendOutput(id, report);
          registry.finish(id, "done");
        })
        .catch((e) => {
          registry.finish(id, "failed", e instanceof Error ? e.message : String(e));
        });
      return `Started background task ${id} ("${description}"). Use TaskOutput with this id to read its result, TaskList to see all tasks, or TaskStop to cancel it.`;
    },
  });

  tools.TaskList = tool({
    description: "Lists all background tasks (from TaskCreate) with their status, id and label.",
    inputSchema: z.object({}),
    execute: async () => summarizeTasks(registry.getSnapshot()),
  });

  tools.TaskOutput = tool({
    description: "Returns a background task's current status and captured output (its final report once done).",
    inputSchema: z.object({
      task_id: z.string().describe("The task id returned by TaskCreate."),
    }),
    execute: async ({ task_id }) => {
      const t = registry.get(task_id);
      if (!t) return `Unknown task "${task_id}". Use TaskList to see the current tasks.`;
      const body = t.output.trim() || "(no output yet)";
      const err = t.error ? `\n[error] ${t.error}` : "";
      return `[${t.status}] ${t.label}\n\n${body}${err}`;
    },
  });

  tools.TaskStop = tool({
    description: "Cancels a running background task by id (aborts its sub-agent). No-op if it already finished.",
    inputSchema: z.object({
      task_id: z.string().describe("The task id to stop."),
    }),
    execute: async ({ task_id }) => {
      const denied = await checkGate(gate, "TaskStop", { task_id });
      if (denied) return denied;
      return registry.stop(task_id)
        ? `Stopped task ${task_id}.`
        : `Task "${task_id}" not found or already finished.`;
    },
  });
}
