import type { tool as aiTool } from "ai";

/**
 * The `ai` package's `tool()`, which only gives its argument back typed. The tools that the app's
 * start reaches (the ones the CLI agents' MCP server shares) use this one: importing `ai` there
 * put @ai-sdk/provider-utils, about 80 KB, in the start bundle for an identity function.
 * defineTool.test.ts checks that the real one still does nothing else.
 */
export const tool: typeof aiTool = ((definition: unknown) => definition) as typeof aiTool;
