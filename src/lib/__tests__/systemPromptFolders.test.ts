import { describe, expect, it } from "vitest";
import { buildSystemPromptBlocks, clearSystemPromptCache } from "@/lib/systemPrompt";

describe("the folders added to a session, in the agent's prompt", () => {
  it("names them next to the project folder", () => {
    clearSystemPromptCache();
    const prompt = buildSystemPromptBlocks({ workspace: "E:\\app", extraFolders: ["D:\\docs", "D:\\assets"] }).join("\n");
    expect(prompt).toContain("The user also gave this session these folders");
    expect(prompt).toContain("- D:\\docs\n- D:\\assets");
  });

  it("says nothing of them when there are none", () => {
    clearSystemPromptCache();
    expect(buildSystemPromptBlocks({ workspace: "E:\\app" }).join("\n")).not.toContain("gave this session these folders");
  });
});
