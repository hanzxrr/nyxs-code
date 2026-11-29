import { tool } from "ai";
import { z } from "zod";

export function createTodoWriteTool() {
  return tool({
    description: `Maintain a structured task list for the current work. The user sees it next to the chat, so it is how they follow your progress and see what's left.

Use it when:
- The task has 3 or more distinct steps, or touches several files or areas.
- The user gives you a list of things to do (numbered or comma-separated): one todo each.
- New steps turn up while you work: add them to the list.

Skip it for a single straightforward change, a question you can just answer, or a task of one or two trivial steps: a list there is noise.

How to use it:
- Write the whole list up front, then update it as you go. Each call replaces the previous list, so always send every item.
- Exactly one task is "in_progress" while you work. Mark it "completed" as soon as it is really done (tests pass, nothing half-finished), not in a batch at the end, and set the next one "in_progress".
- If a task is blocked or turns out to be unnecessary, say so in its content or remove it; never mark it completed.
- Before your final summary, the list must match reality: no finished work left as pending or in progress.

Each todo has: content (imperative, e.g. "Add pricing section"), status ("pending" | "in_progress" | "completed"), and optionally activeForm (present continuous, e.g. "Adding pricing section").`,
    inputSchema: z.object({
      todos: z
        .array(
          z.object({
            content: z.string().describe("The task description (imperative form)."),
            status: z.enum(["pending", "in_progress", "completed"]),
            activeForm: z.string().optional().describe("Present-continuous label shown while in progress."),
          }),
        )
        .describe("The full, current task list."),
    }),
    execute: async ({ todos }) => `Task list updated (${todos.length} item(s)).`,
  });
}
