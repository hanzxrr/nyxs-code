import { tool } from "ai";
import { z } from "zod";
import type { ToolContext } from "@/tools/context";
import { requestShowPane, SHOWABLE_PANES } from "@/lib/showPane";

export const SHOW_PANE_TOOL_NAME = "ShowPane";

const PANE_NAMES = { diff: "Changes", terminal: "Terminal", preview: "Preview", files: "Files" } as const;

const DESCRIPTION = `Shows a pane in the user's right panel, beside this chat. Use it when seeing something helps the user: the Changes of a file you want them to review, the Terminal where their server runs, the built-in browser, a file in Files. It only opens the pane and reads nothing back.
- \`diff\`: the Changes view, at \`path\`'s changes when given.
- \`terminal\`: the Terminal view.
- \`preview\`: the built-in browser (load a page with the browser tools or Preview).
- \`files\`: the Files view, with \`path\` open when given.
Don't open panes the user didn't need; one per moment is enough.`;

/** ShowPane for the built-in models: brings up one of the panel's own views for the chat. */
export function createShowPaneTool(ctx: ToolContext) {
  return tool({
    description: DESCRIPTION,
    inputSchema: z.object({
      pane: z.enum(SHOWABLE_PANES).describe("The pane to show."),
      path: z
        .string()
        .optional()
        .describe("diff: the file whose changes to show. files: the file to open. Relative to the project, or absolute."),
    }),
    execute: async ({ pane, path }) => {
      const usesPath = pane === "diff" || pane === "files";
      const abs = usesPath && path?.trim() ? ctx.resolve(path.trim()) : undefined;
      requestShowPane({ chat: ctx.sessionKey, pane, path: abs });
      return `Showing ${PANE_NAMES[pane]} in the user's panel${abs ? ` at ${path}` : ""}.`;
    },
  });
}
