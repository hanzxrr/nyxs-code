export const BASH_TOOL_NAME = "Bash";
export const READ_TOOL_NAME = "Read";
export const WRITE_TOOL_NAME = "Write";
export const EDIT_TOOL_NAME = "Edit";
export const GLOB_TOOL_NAME = "Glob";
export const GREP_TOOL_NAME = "Grep";
export const LIST_DIR_TOOL_NAME = "ListDir";
export const WEB_FETCH_TOOL_NAME = "WebFetch";
export const WEB_SEARCH_TOOL_NAME = "WebSearch";
export const AGENT_TOOL_NAME = "Agent";
export const READ_PDF_TOOL_NAME = "ReadPdf";
export const WATCH_VIDEO_TOOL_NAME = "WatchVideo";
export const WRITE_PLAN_TOOL_NAME = "WritePlan";
export const REQUEST_PERMISSION_TOOL_NAME = "RequestPermission";
export const RETRIEVE_CONTEXT_TOOL_NAME = "retrieve_context";
/** The same search for the CLI agents, on an MCP server Nyxs hosts (lib/codeSearchMcp.ts). */
export const CODE_SEARCH_MCP_SERVER = "nyxs-search";
export const CODE_SEARCH_MCP_TOOL = "search_code";

/** The project's history (past sessions, memories, commits), by the same name everywhere. */
export const HISTORY_SEARCH_TOOL_NAME = "search_history";

/** Whether a tool name is the code search, built in or as Claude Code names the MCP one. */
export function isCodeSearchTool(toolName: string): boolean {
  return toolName === RETRIEVE_CONTEXT_TOOL_NAME || toolName === `mcp__${CODE_SEARCH_MCP_SERVER}__${CODE_SEARCH_MCP_TOOL}`;
}

/** Whether a tool name is the history search, built in or through the MCP server. */
export function isHistorySearchTool(toolName: string): boolean {
  return toolName === HISTORY_SEARCH_TOOL_NAME || toolName === `mcp__${CODE_SEARCH_MCP_SERVER}__${HISTORY_SEARCH_TOOL_NAME}`;
}
export const LSP_TOOL_NAME = "Lsp";
export const GIT_DIFF_TOOL_NAME = "GitDiff";
