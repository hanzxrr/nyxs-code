import { CODE_SEARCH_DESCRIPTION } from "@/lib/codeSearch";
import { RETRIEVE_CONTEXT_TOOL_NAME } from "../toolNames";

export function getRetrieveContextDescription(): string {
  return `${RETRIEVE_CONTEXT_TOOL_NAME} — ${CODE_SEARCH_DESCRIPTION}`;
}
