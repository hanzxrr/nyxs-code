import { describe, expect, it } from "vitest";
import { nyxsTool } from "@/lib/agentCli";
import { describeToolCall } from "@/lib/toolDetail";

describe("a CLI making a picture with its own tools", () => {
  it("shows Antigravity's image sub-agent as Nyxs' image tool", () => {
    // As Antigravity sends it: each argument quoted once more.
    const tool = nyxsTool("", "invoke_subagent", {
      Prompt: '"Genera una imagen realista de un atardecer sobre el mar"',
      Role: '"Generador de imágenes"',
      TypeName: '"image-generator"',
    });
    expect(tool).toEqual({ name: "GenerateImage", input: { prompt: "Genera una imagen realista de un atardecer sobre el mar" } });
    expect(describeToolCall(tool.name, tool.input)).toEqual({ name: "GenerateImage", detail: "Genera una imagen realista de un atardecer sobre el mar" });
  });

  it("leaves its other sub-agents alone", () => {
    expect(nyxsTool("", "invoke_subagent", { Role: '"Responder"', TypeName: '"self"' }).name).toBe("invoke_subagent");
  });

  it("knows other CLIs' image tools by name", () => {
    expect(nyxsTool("", "image_generation", { prompt: "a logo" })).toMatchObject({ name: "GenerateImage", input: { prompt: "a logo" } });
    expect(nyxsTool("", "generate_image", { prompt: "a cat" }).name).toBe("GenerateImage");
  });
});
