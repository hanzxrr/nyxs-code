import { describe, expect, it, vi } from "vitest";

const events = vi.hoisted(() => [] as { type: string; server: string }[]);
vi.mock("@/lib/events", () => ({ emitEvent: (e: { type: string; server: string }) => events.push(e) }));

import { connectMcpTools } from "@/lib/turnTools";

describe("a connector that can't connect", () => {
  it("is recorded for the Connectors page and never written into the reply", () => {
    const tools = connectMcpTools({ tools: {}, errors: ["The New Pipeline: error sending request"] }, undefined);
    expect(tools).toEqual({});
    expect(events).toEqual([{ type: "mcp.server_failed", server: "The New Pipeline: error sending request" }]);
  });
});
