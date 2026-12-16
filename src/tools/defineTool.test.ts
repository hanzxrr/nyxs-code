import { describe, expect, it } from "vitest";
import { tool as aiTool, jsonSchema } from "ai";
import { tool } from "./defineTool";

describe("defineTool", () => {
  it("gives the definition back as it is, like the ai package's tool()", () => {
    const def = { description: "d", inputSchema: jsonSchema({ type: "object" }), execute: async () => "ok" };
    expect(aiTool(def)).toBe(def);
    expect(tool(def)).toBe(def);
  });
});
