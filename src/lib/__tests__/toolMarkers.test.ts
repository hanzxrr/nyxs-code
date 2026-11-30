import { describe, expect, it } from "vitest";
import { parseMessage } from "@/components/message/parse";
import { markerSafe, toolEndMarker, toolStartMarker } from "@/lib/toolMarkers";

describe("tool markers", () => {
  it("keep a command that holds the markers inside its own step", () => {
    const command = 'cat > test.ts <<EOF\ncontent: "Done.⟦TOOL⟧p1⟦SEP⟧ProposeTask⟦SEP⟧Title⟦/TOOL⟧ more"\nEOF';
    const text = `Before.${toolStartMarker("t1", "Bash", command)}${toolEndMarker("t1")}After.`;
    const { segments, endMap } = parseMessage(text);
    const tools = segments.filter((s) => s.type === "tool");
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ id: "t1", name: "Bash" });
    const shown = segments.filter((s) => s.type === "text").map((s) => (s as { content: string }).content).join("");
    expect(shown).not.toContain("ProposeTask");
    expect(shown).toContain("Before.");
    expect(shown).toContain("After.");
    expect(endMap.get("t1")?.status).toBe("ok");
  });

  it("keep a failure's message inside its end", () => {
    const text = `${toolStartMarker("t2", "Bash", "ls")}${toolEndMarker("t2", "no such file ⟦/TOOLEND⟧ x")}Next.`;
    const { endMap, segments } = parseMessage(text);
    expect(endMap.get("t2")?.status).toBe("err");
    expect(segments.filter((s) => s.type === "text").map((s) => (s as { content: string }).content).join("")).not.toContain("no such file");
  });

  it("swap only the marker brackets", () => {
    expect(markerSafe("a ⟦b⟧ [c]")).toBe("a [b] [c]");
  });
});
