import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { deniedReadIn, HISTORY_SEARCH_DESCRIPTION, searchCodeText, searchHistoryText } from "@/lib/codeSearch";
import { HISTORY_KINDS } from "@/lib/rag";
import { getRetrieveContextDescription } from "@/tools/RetrieveContext/prompt";
import type { ToolContext } from "@/tools/context";
import { HISTORY_SEARCH_TOOL_NAME } from "@/tools/toolNames";
import { chatSearchEnabled } from "@/lib/memorySettings";

/** The project's searches: its code (retrieve_context) and its history (search_history). */
export function addRetrieveContextTools(tools: ToolSet, ctx: ToolContext): void {
  const { workspace } = ctx;
  tools.retrieve_context = tool({
    description: getRetrieveContextDescription(),
    inputSchema: z.object({
      query: z.string().describe("A name, or words for what the code you're looking for does."),
      limit: z.number().int().min(1).max(50).optional().describe("How many passages to return (default from settings)."),
      path: z.string().optional().describe('A folder, file or glob to search within ("src/lib", "*.tsx").'),
    }),
    execute: async ({ query, limit, path }) => {
      try {
        return await searchCodeText(workspace, { query, limit, path }, deniedReadIn(workspace));
      } catch (e) {
        return `retrieve_context failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
  });
  // Settings › Your Nyxs › "Search and reference chats" off: no earlier sessions to search.
  if (!chatSearchEnabled(workspace)) return;
  tools[HISTORY_SEARCH_TOOL_NAME] = tool({
    description: HISTORY_SEARCH_DESCRIPTION,
    inputSchema: z.object({
      query: z.string().describe("The names and words the earlier work would have used."),
      limit: z.number().int().min(1).max(50).optional().describe("How many matches to return (default from settings)."),
      kind: z.enum(HISTORY_KINDS).optional().describe("Only this kind: session, summary, message, memory or commit."),
      all_projects: z.boolean().optional().describe("In the user's other recent projects too, when they refer to another project or to work done elsewhere."),
    }),
    execute: async ({ query, limit, kind, all_projects }) => {
      try {
        return await searchHistoryText(workspace, { query, limit, kind, allProjects: all_projects });
      } catch (e) {
        return `${HISTORY_SEARCH_TOOL_NAME} failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
  });
}
