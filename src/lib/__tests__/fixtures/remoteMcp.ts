import type { InvokeImpl } from "@/lib/mcp";

type Json = Record<string, unknown>;

export interface RemoteCall {
  method: string;
  params: Json;
  /** The connector as the interface named it to Rust. */
  server: Json;
  language?: string;
}

/** A remote MCP server behind Rust's commands (src-tauri/src/connectors): `answer` gives the
 *  result of each method, and what it throws is the command's error. The HTTP side is tested in
 *  Rust, against real servers. */
export function remoteMcp(answer: (method: string, params: Json) => unknown) {
  const calls: RemoteCall[] = [];
  const invokeImpl = (async (cmd: string, args: Json = {}) => {
    if (cmd !== "mcp_http_connect" && cmd !== "mcp_http_request") throw new Error(`unexpected ${cmd}`);
    const method = cmd === "mcp_http_connect" ? "initialize" : String(args.method);
    const params = (args.params ?? {}) as Json;
    calls.push({ method, params, server: args.server as Json, language: args.language as string | undefined });
    if (method === "initialize") {
      return (await answer(method, params)) ?? { protocolVersion: "2025-06-18", capabilities: {} };
    }
    return answer(method, params);
  }) as InvokeImpl;
  return { invokeImpl, calls };
}
